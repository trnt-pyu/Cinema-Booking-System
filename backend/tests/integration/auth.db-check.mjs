import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { verifyAccessToken } from '../../src/middleware/auth.middleware.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-03 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const delivered = [];
const origin = 'http://localhost:5173';
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const app = createApp({ database: db });
app.locals.authService = createAuthService(db, {
  jwtSecret: 'a03-ci-secret-not-real',
  verificationCodePepper: 'a03-ci-pepper-not-real',
  sendVerificationCode: async (message) => delivered.push(message),
});

after(async () => {
  await db.destroy();
});

test('A-03 register -> verify -> login -> refresh -> logout on PostgreSQL', async (t) => {
  const email = `a03-${randomUUID()}@example.test`;
  const password = 'Password1';
  t.after(async () => {
    await db('users').where({ email }).del();
  });

  const register = await request(app).post('/api/v1/auth/register').send({ email, password });
  assert.equal(register.status, 201);
  assert.equal(register.body.data.emailVerified, false);
  assert.ok(!('password_hash' in register.body.data));
  assert.ok(!('code' in register.body.data));
  assert.ok(!('code_hash' in register.body.data));

  const duplicate = await request(app).post('/api/v1/auth/register').send({ email, password });
  assert.equal(duplicate.status, 409);

  const earlyLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
  assert.equal(earlyLogin.status, 403);
  assert.equal(earlyLogin.body.error.code, 'EMAIL_NOT_VERIFIED');

  const code = delivered.at(-1).code;
  const badCode = await request(app).post('/api/v1/auth/verify-email').send({ email, code: code === '000000' ? '000001' : '000000' });
  assert.equal(badCode.status, 400);

  await db('email_verification_tokens').where({ user_id: register.body.data.userId }).update({ expires_at: new Date(Date.now() - 1000) });
  const expired = await request(app).post('/api/v1/auth/verify-email').send({ email, code });
  assert.equal(expired.status, 400);
  assert.equal(expired.body.error.code, 'INVALID_CODE');
  await db('email_verification_tokens').where({ user_id: register.body.data.userId }).update({ expires_at: new Date(Date.now() + 60000) });
  const verify = await request(app).post('/api/v1/auth/verify-email').send({ email, code });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.emailVerified, true);
  const reusedCode = await request(app).post('/api/v1/auth/verify-email').send({ email, code });
  assert.equal(reusedCode.status, 400);
  assert.equal(reusedCode.body.error.code, 'INVALID_CODE');

  const login = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
  assert.equal(login.status, 200);
  assert.ok(login.body.data.accessToken);
  assert.ok(cookieOf(login));
  assert.equal(login.body.data.refreshToken, undefined);
  assert.ok(!('password_hash' in login.body.data));
  assert.ok(!('sessionId' in login.body.data));

  const wrongPassword = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'WrongPassword1' });
  assert.equal(wrongPassword.status, 401);

  const refresh = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', login.body.data.userId);
  assert.equal(refresh.status, 200);
  assert.ok(cookieOf(refresh));
  assert.equal(refresh.body.data.refreshToken, undefined);

  const logout = await request(app).post('/api/v1/auth/logout').set('Origin', origin).set('Cookie', cookieOf(refresh)).set('X-Session-User', login.body.data.userId);
  assert.equal(logout.status, 200);
  assert.equal(logout.body.data.loggedOut, true);

  const reuse = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', login.body.data.userId);
  assert.equal(reuse.status, 401);
});

test('S-01 manager and staff login/refresh resolve cinemaId from staff_assignments on PostgreSQL', async (t) => {
  const suffix = randomUUID();
  const managerEmail = `s01-mgr-${suffix}@example.test`;
  const staffEmail = `s01-staff-${suffix}@example.test`;
  const password = 'Password1';
  const salt = 's01-ci-salt';
  const passwordHash = `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
  let cinemaId;
  t.after(async () => {
    await db('users').whereIn('email', [managerEmail, staffEmail]).del();
    if (cinemaId) await db('cinemas').where({ id: cinemaId }).del();
  });

  const [cinema] = await db('cinemas').insert({ name: `S01 Scope ${suffix}`, address: 'CI Sandbox' }).returning(['id']);
  cinemaId = cinema.id;
  const [manager] = await db('users').insert({ email: managerEmail, password_hash: passwordHash, role: 'manager', email_verified: true }).returning(['id']);
  const [staff] = await db('users').insert({ email: staffEmail, password_hash: passwordHash, role: 'staff', email_verified: true }).returning(['id']);
  await db('staff_assignments').insert([
    { user_id: manager.id, cinema_id: cinemaId, role: 'manager' },
    { user_id: staff.id, cinema_id: cinemaId, role: 'staff' },
  ]);

  app.locals.jwtSecret = 'a03-ci-secret-not-real';

  for (const [email, role, id] of [
    [managerEmail, 'manager', manager.id],
    [staffEmail, 'staff', staff.id],
  ]) {
    const login = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
    assert.equal(login.status, 200);
    const loginClaims = await verifyAccessToken(login.body.data.accessToken, 'a03-ci-secret-not-real');
    assert.deepEqual(loginClaims, { userId: id, role, cinemaId });

    const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${login.body.data.accessToken}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.cinemaId, cinemaId);

    const refresh = await request(app).post('/api/v1/auth/refresh')
      .set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', id);
    assert.equal(refresh.status, 200);
    const refreshClaims = await verifyAccessToken(refresh.body.data.accessToken, 'a03-ci-secret-not-real');
    assert.deepEqual(refreshClaims, { userId: id, role, cinemaId });
  }
});
