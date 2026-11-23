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
  const adminLogin = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
  assert.equal(adminLogin.status, 200);
  const adminAccess = await request(app).get('/api/v1/reports/revenue')
    .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`);
  assert.equal(adminAccess.status, 200);

  // Customer login -> forbidden from the admin/manager reports API.
  const customerLogin = await request(app).post('/api/v1/auth/login').send({ email: customerEmail, password });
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

  // Refresh rotation, then reuse of the old token revokes the whole family.
  const refresh1 = await request(app).post('/api/v1/auth/refresh')
    .send({ refreshToken: customerLogin.body.data.refreshToken });
  assert.equal(refresh1.status, 200);
  const rotatedToken = refresh1.body.data.refreshToken;

  const reuse = await request(app).post('/api/v1/auth/refresh')
    .send({ refreshToken: customerLogin.body.data.refreshToken });
  assert.equal(reuse.status, 401);

  const familyDead = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rotatedToken });
  assert.equal(familyDead.status, 401);

  // A fresh login still works and logout revokes the session.
  const relogin = await request(app).post('/api/v1/auth/login').send({ email: customerEmail, password });
  assert.equal(relogin.status, 200);
  const logout = await request(app).post('/api/v1/auth/logout')
    .send({ refreshToken: relogin.body.data.refreshToken });
  assert.equal(logout.status, 200);
  const afterLogout = await request(app).post('/api/v1/auth/refresh')
    .send({ refreshToken: relogin.body.data.refreshToken });
  assert.equal(afterLogout.status, 401);
});
