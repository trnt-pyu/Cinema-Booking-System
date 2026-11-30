import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { signTestToken, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-04 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
const delivered = [];
app.locals.authService = createAuthService(db, {
  jwtSecret: TEST_JWT_SECRET,
  verificationCodePepper: 'a04-ci-pepper-not-real',
  sendVerificationCode: async (message) => delivered.push(message),
});

const password = 'Password1';
const origin = 'http://localhost:5173';
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const cookieValue = (cookie) => decodeURIComponent(cookie.split('=')[1]);
function passwordHash() {
  const salt = 'a04-salt';
  return `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

test('A-04 JWT/RBAC/refresh-reuse over HTTP on PostgreSQL', async (t) => {
  const suffix = randomUUID();
  const customerEmail = `a04-customer-${suffix}@example.test`;
  const adminEmail = `a04-admin-${suffix}@example.test`;
  t.after(async () => {
    await db('users').whereIn('email', [customerEmail, adminEmail]).del();
    await db.destroy();
  });

  // Seed a verified admin so we can prove a valid token reaches an allowed API.
  await db('users').insert({ email: adminEmail, password_hash: passwordHash(), role: 'admin', email_verified: true });

  // Register + verify a customer.
  const register = await request(app).post('/api/v1/auth/register').send({ email: customerEmail, password });
  assert.equal(register.status, 201);
  const verify = await request(app).post('/api/v1/auth/verify-email')
    .send({ email: customerEmail, code: delivered.at(-1).code });
  assert.equal(verify.status, 200);

  // Admin login -> valid token accesses an allowed API (reports).
  const adminLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: adminEmail, password });
  assert.equal(adminLogin.status, 200);
  const adminAccess = await request(app).get('/api/v1/reports/revenue')
    .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`);
  assert.equal(adminAccess.status, 200);

  // Customer login -> forbidden from the admin/manager reports API.
  const customerLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: customerEmail, password });
  assert.equal(customerLogin.status, 200);
  const customerForbidden = await request(app).get('/api/v1/reports/revenue')
    .set('Authorization', `Bearer ${customerLogin.body.data.accessToken}`);
  assert.equal(customerForbidden.status, 403);

  // Expired and wrong-secret access tokens are rejected.
  const expired = signTestToken({ role: 'admin' }, { expiresInSeconds: -10 });
  const expiredRes = await request(app).get('/api/v1/reports/revenue').set('Authorization', `Bearer ${expired}`);
  assert.equal(expiredRes.status, 401);
  const wrongSecret = signTestToken({ role: 'admin' }, { secret: 'not-the-ci-secret' });
  const wrongRes = await request(app).get('/api/v1/reports/revenue').set('Authorization', `Bearer ${wrongSecret}`);
  assert.equal(wrongRes.status, 401);

  // A tab holding a different account ID cannot rotate or revoke this cookie.
  const wrongUserRefresh = await request(app).post('/api/v1/auth/refresh')
    .set('Origin', origin).set('Cookie', cookieOf(customerLogin)).set('X-Session-User', adminLogin.body.data.userId);
  assert.equal(wrongUserRefresh.status, 401);
  const wrongUserLogout = await request(app).post('/api/v1/auth/logout')
    .set('Origin', origin).set('Cookie', cookieOf(customerLogin)).set('X-Session-User', adminLogin.body.data.userId);
  assert.equal(wrongUserLogout.status, 401);
  assert.equal(wrongUserLogout.headers['set-cookie'], undefined);

  // Refresh rotation, then reuse of the old token revokes only that chain.
  const refresh1 = await request(app).post('/api/v1/auth/refresh')
    .set('Origin', origin).set('Cookie', cookieOf(customerLogin)).set('X-Session-User', customerLogin.body.data.userId);
  assert.equal(refresh1.status, 200);
  const rotatedToken = cookieOf(refresh1);

  // A second, independent login for the same user (must survive the reuse revoke).
  const otherLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: customerEmail, password });
  assert.equal(otherLogin.status, 200);

  const reuse = await request(app).post('/api/v1/auth/refresh')
    .set('Origin', origin).set('Cookie', cookieOf(customerLogin)).set('X-Session-User', customerLogin.body.data.userId);
  assert.equal(reuse.status, 401);

  const familyDead = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', rotatedToken).set('X-Session-User', customerLogin.body.data.userId);
  assert.equal(familyDead.status, 401);

  // The independent session is untouched and can still refresh.
  const otherSurvives = await request(app).post('/api/v1/auth/refresh')
    .set('Origin', origin).set('Cookie', cookieOf(otherLogin)).set('X-Session-User', otherLogin.body.data.userId);
  assert.equal(otherSurvives.status, 200);

  // Queue two uses of the same token behind a row lock to force concurrent replay.
  const concurrentLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: customerEmail, password });
  assert.equal(concurrentLogin.status, 200);
  const concurrentCookie = cookieOf(concurrentLogin);
  const concurrentToken = cookieValue(concurrentCookie);
  const tokenHash = crypto.createHash('sha256').update(concurrentToken).digest('hex');
  const blocker = await db.transaction();
  let attempts;
  try {
    // refresh() locks the live user row before it locks refresh_sessions.
    // Block the first serialization point so both refresh requests queue together.
    await blocker('users').where({ id: concurrentLogin.body.data.userId }).forUpdate().first();
    attempts = [1, 2].map(() => request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', concurrentCookie).set('X-Session-User', concurrentLogin.body.data.userId).then((res) => res));
    const deadline = Date.now() + 5000;
    let waiting = 0;
    while (Date.now() < deadline) {
      const result = await db.raw(
        `select count(*)::int as count
         from pg_stat_activity
         where datname = current_database()
           and wait_event_type = 'Lock'
           and query ilike '%"users"%'
           and query ilike '%for update%'`,
      );
      waiting = result.rows[0].count;
      if (waiting >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(waiting >= 2, 'both refresh requests should wait for the session lock');
  } finally {
    await blocker.commit();
  }
  const concurrent = await Promise.all(attempts);
  assert.deepEqual(concurrent.map((res) => res.status).sort(), [200, 401]);
  const winner = concurrent.find((res) => res.status === 200);
  const replayedWinner = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(winner)).set('X-Session-User', concurrentLogin.body.data.userId);
  assert.equal(replayedWinner.status, 401);

  // A fresh login still works and logout revokes the session.
  const relogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: customerEmail, password });
  assert.equal(relogin.status, 200);
  const logout = await request(app).post('/api/v1/auth/logout')
    .set('Origin', origin).set('Cookie', cookieOf(relogin)).set('X-Session-User', relogin.body.data.userId);
  assert.equal(logout.status, 200);
  const afterLogout = await request(app).post('/api/v1/auth/refresh')
    .set('Origin', origin).set('Cookie', cookieOf(relogin)).set('X-Session-User', relogin.body.data.userId);
  assert.equal(afterLogout.status, 401);
});
