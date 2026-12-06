import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-09 password reset integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const codes = [];
const resets = [];
const origin = 'http://localhost:5173';
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const JWT_SECRET = 'a09-ci-secret-not-real';
// Let the concurrency regression reach the database past the fixture's single IP.
const app = createApp({ database: db, securityOptions: { forgotPassword: { limit: 20 } } });
app.locals.jwtSecret = JWT_SECRET;
app.locals.authService = createAuthService(db, {
  jwtSecret: JWT_SECRET,
  verificationCodePepper: 'a09-ci-pepper-not-real',
  sendVerificationCode: async (message) => codes.push(message),
  sendPasswordReset: async (message) => resets.push(message),
});
const api = (path) => request(app).post(`/api/v1/auth/${path}`);
const login = (email, password) => api('login').set('Origin', origin).send({ email, password });
// The reset email is sent after the response, so give it a moment.
const settle = () => sleep(100);

test('A-09 forgot password -> reset -> old credentials die, on PostgreSQL', async (t) => {
  const email = `a09-${randomUUID()}@example.test`;
  const unverifiedEmail = `a09u-${randomUUID()}@example.test`;
  const oldPassword = 'Password1';
  const newPassword = 'NewPassw0rd2';
  t.after(async () => {
    await db('users').whereIn('email', [email, unverifiedEmail]).del();
    await db.destroy();
  });

  assert.equal((await api('register').send({ email, password: oldPassword })).status, 202);
  assert.equal((await api('verify-email').send({ email, password: oldPassword, code: codes.at(-1).code })).status, 200);
  assert.equal((await api('register').send({ email: unverifiedEmail, password: oldPassword })).status, 202);
  const { id: userId } = await db('users').where({ email }).first('id');

  const session = await login(email, oldPassword);
  assert.equal(session.status, 200);
  const oldAccess = session.body.data.accessToken;
  const oldCookie = cookieOf(session);
  assert.equal((await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${oldAccess}`)).status, 200);

  await t.test('ten concurrent requests issue one link and answer like unknown and unverified emails', async () => {
    const concurrent = await Promise.all(Array.from({ length: 10 }, () => api('forgot-password').send({ email })));
    const [known] = concurrent;
    const unknown = await api('forgot-password').send({ email: `nobody-${randomUUID()}@example.test` });
    const unverified = await api('forgot-password').send({ email: unverifiedEmail });
    await settle();
    for (const response of [...concurrent, unknown, unverified]) {
      assert.equal(response.status, known.status);
      assert.deepEqual(response.body, known.body);
    }
    assert.equal(known.status, 202);
    assert.equal(resets.length, 1);
    assert.equal(resets[0].email, email);

    const again = await api('forgot-password').send({ email });
    await settle();
    assert.equal(again.status, 202);
    assert.equal(resets.length, 1, 'cooldown: no second email');

    const stored = await db('password_reset_tokens').where({ user_id: userId });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].used, false);
    assert.ok(stored[0].expires_at.getTime() > Date.now());
    assert.notEqual(stored[0].token_hash, resets[0].token);
    assert.ok(!JSON.stringify(stored).includes(resets[0].token));
  });

  await t.test('a newer link replaces the older one', async () => {
    const first = resets.at(-1).token;
    await db('password_reset_tokens').where({ user_id: userId }).update({ created_at: new Date(Date.now() - 5 * 60 * 1000) });
    assert.equal((await api('forgot-password').send({ email })).status, 202);
    await settle();
    assert.equal(resets.length, 2);
    const second = resets.at(-1).token;
    assert.notEqual(second, first);
    assert.equal((await api('reset-password').send({ token: first, password: newPassword })).status, 400);
  });

  await t.test('bad, expired and malformed tokens change nothing', async () => {
    const real = resets.at(-1).token;
    const wrong = `${real.slice(0, -1)}${real.endsWith('A') ? 'B' : 'A'}`;
    assert.equal((await api('reset-password').send({ token: wrong, password: newPassword })).status, 400);
    assert.equal((await api('reset-password').send({ token: 'short', password: newPassword })).status, 400);
    assert.equal((await api('reset-password').send({ token: real, password: 'weak' })).status, 400);
    await db('password_reset_tokens').where({ user_id: userId, used: false }).update({ expires_at: new Date(Date.now() - 1000) });
    const expired = await api('reset-password').send({ token: real, password: newPassword });
    assert.equal(expired.status, 400);
    assert.equal(expired.body.error.code, 'INVALID_RESET_TOKEN');
    assert.equal((await login(email, oldPassword)).status, 200, 'the old password still works');
    await db('password_reset_tokens').where({ user_id: userId, used: false }).update({ expires_at: new Date(Date.now() + 60000) });
  });

  await t.test('concurrent use of one link succeeds exactly once, then everything old is revoked', async () => {
    const token = resets.at(-1).token;
    const results = await Promise.all([1, 2, 3].map(() => api('reset-password').send({ token, password: newPassword })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);

    assert.equal((await login(email, oldPassword)).status, 401);
    assert.equal((await login(email, newPassword)).status, 200);
    assert.equal((await api('refresh').set('Origin', origin).set('Cookie', oldCookie).set('X-Session-User', userId)).status, 401, 'old refresh session revoked');
    assert.equal((await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${oldAccess}`)).status, 401, 'old access token rejected at once');
    assert.equal((await api('reset-password').send({ token, password: 'Another1Pass' })).status, 400, 'a link is single use');
    assert.equal((await db('password_reset_tokens').where({ user_id: userId, used: false })).length, 0);
  });
});
