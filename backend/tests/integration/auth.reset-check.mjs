import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { openD12RuntimePool } from '../helpers/d12-role-pools.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-09 password reset integration tests only run on cinema_test');
}
// `db` is the fixture owner: setup, inspection and cleanup only. The app and service below run on `runtime`,
// which is the restricted Core pool under D12_ROLE_QA=1 (d12-role-qa.mjs) and the same connection otherwise.
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const restricted = await openD12RuntimePool(connection, 'core');
const runtime = restricted ?? db;
const codes = [];
const resets = [];
const origin = 'http://localhost:5173';
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const JWT_SECRET = 'synthetic-a09-ci-secret-not-real-32-bytes';
// Let the concurrency regression reach the database past the fixture's single IP.
const app = createApp({ database: runtime, securityOptions: { forgotPassword: { limit: 20 } } });
app.locals.jwtSecret = JWT_SECRET;
app.locals.authService = createAuthService(runtime, {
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

test('A-09 hourly quota and retention of an undelivered link, on PostgreSQL', async (t) => {
  const email = `a09q-${randomUUID()}@example.test`;
  const password = 'Password1';
  t.after(async () => {
    await db('users').where({ email }).del();
  });
  assert.equal((await api('register').send({ email, password })).status, 202);
  assert.equal((await api('verify-email').send({ email, password, code: codes.at(-1).code })).status, 200);
  const { id: userId } = await db('users').where({ email }).first('id');
  const sent = [];
  let failing = false;
  const service = createAuthService(runtime, {
    jwtSecret: JWT_SECRET,
    verificationCodePepper: 'a09-ci-pepper-not-real',
    sendPasswordReset: async (message) => {
      if (failing) throw new Error('SMTP down');
      sent.push(message);
    },
  });
  const outcome = { accepted: true };
  // The 60-second cooldown is not under test here, so age the tokens past it between requests.
  const ageTokens = (minutes) => db('password_reset_tokens').where({ user_id: userId })
    .update({ created_at: db.raw(`created_at - interval '${minutes} minutes'`) });

  for (let i = 0; i < 3; i += 1) {
    assert.deepEqual(await service.requestPasswordReset({ email }), outcome);
    await settle();
    await ageTokens(2);
  }
  assert.equal(sent.length, 3);
  assert.deepEqual(await service.requestPasswordReset({ email }), outcome);
  await settle();
  assert.equal(sent.length, 3, 'the fourth request inside the hour must not send an email');
  assert.equal((await db('password_reset_tokens').where({ user_id: userId }).count({ n: '*' }).first()).n, '3');

  // An hour later the quota is free again; a failed delivery leaves the previous link usable.
  await ageTokens(61);
  const previous = sent.at(-1).token;
  failing = true;
  assert.deepEqual(await service.requestPasswordReset({ email }), outcome);
  await settle();
  // The failed token is voided by background compensation; poll instead of trusting a fixed 100 ms under load.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const latest = await db('password_reset_tokens').where({ user_id: userId }).orderBy('created_at', 'desc').first('used');
    if (latest?.used === true) break;
    await sleep(100);
  }
  const stored = await db('password_reset_tokens').where({ user_id: userId }).orderBy('created_at');
  assert.equal(stored.length, 4, 'the failed attempt remains in the database');
  assert.equal(stored.at(-1).used, true, 'the failed token cannot be redeemed');
  assert.deepEqual(await service.resetPassword({ token: previous, password: 'NewPassw0rd2' }), { passwordReset: true });
});

test('A-09 pending reset deliveries, on PostgreSQL', async (t) => {
  async function fixture(subtest) {
    const email = `a09-pending-${randomUUID()}@example.test`;
    const [user] = await db('users').insert({
      email,
      password_hash: 'unused',
      role: 'customer',
      email_verified: true,
    }).returning('id');
    const tokens = () => db('password_reset_tokens').where({ user_id: user.id });
    subtest.after(() => db('users').where({ id: user.id }).del());
    const deliveries = [];
    const service = createAuthService(runtime, {
      jwtSecret: JWT_SECRET,
      verificationCodePepper: 'a09-ci-pepper-not-real',
      sendPasswordReset: ({ token }) => new Promise((resolve, reject) => deliveries.push({
        token,
        succeed: resolve,
        fail: () => reject(new Error('SMTP down')),
      })),
    });
    return {
      tokens,
      deliveries,
      requestReset: () => service.requestPasswordReset({ email }),
      async issue() {
        await tokens().update({ created_at: db.raw("created_at - interval '2 minutes'") });
        const before = deliveries.length;
        assert.deepEqual(await service.requestPasswordReset({ email }), { accepted: true });
        assert.equal(deliveries.length, before + 1);
        return deliveries.at(-1);
      },
      reset: ({ token }) => service.resetPassword({ token, password: 'NewPassw0rd2' }),
    };
  }

  await t.test('two overlapping failed deliveries leave the last delivered link usable', async (subtest) => {
    const { issue, reset, tokens } = await fixture(subtest);
    const first = await issue();
    first.succeed();
    await settle();
    const second = await issue();
    const third = await issue();
    second.fail();
    await settle();
    third.fail();
    await settle();

    assert.deepEqual((await tokens().orderBy('created_at')).map(({ used }) => used), [false, true, true]);
    assert.deepEqual(await reset(first), { passwordReset: true });
  });

  await t.test('consecutive SMTP failures count toward cooldown and hourly quota', async (subtest) => {
    const { issue, reset, tokens, deliveries, requestReset } = await fixture(subtest);
    const first = await issue();
    first.succeed();
    await settle();

    for (let i = 0; i < 2; i += 1) {
      const failed = await issue();
      failed.fail();
      // Wait for the background transaction to mark the latest attempt used.
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if ((await tokens().orderBy('created_at', 'desc').first('used')).used) break;
        await sleep(25);
      }
      const before = deliveries.length;
      assert.deepEqual(await requestReset(), { accepted: true });
      assert.equal(deliveries.length, before, 'a failed attempt still triggers the cooldown');
    }

    await tokens().update({ created_at: db.raw("created_at - interval '2 minutes'") });
    assert.deepEqual(await requestReset(), { accepted: true });
    assert.equal(deliveries.length, 3, 'failed attempts still consume the hourly quota');
    assert.deepEqual((await tokens().orderBy('created_at')).map(({ used }) => used), [false, true, true]);
    assert.deepEqual(await reset(first), { passwordReset: true });
  });

  await t.test('the previous link can be redeemed during delivery', async (subtest) => {
    const { issue, reset } = await fixture(subtest);
    const first = await issue();
    first.succeed();
    await settle();
    const pending = await issue();

    try {
      assert.deepEqual(await reset(first), { passwordReset: true });
    } finally {
      pending.succeed();
      await settle();
    }
    assert.deepEqual(await reset(pending), { error: 'INVALID_RESET_TOKEN' });
  });

  await t.test('failure after redemption leaves all used links spent', async (subtest) => {
    const { issue, reset, tokens } = await fixture(subtest);
    const first = await issue();
    first.succeed();
    await settle();
    const pending = await issue();
    try {
      assert.deepEqual(await reset(pending), { passwordReset: true });
    } finally {
      pending.fail();
      await settle();
    }
    assert.equal((await tokens().where({ used: false })).length, 0);
    assert.deepEqual(await reset(first), { error: 'INVALID_RESET_TOKEN' });
    assert.deepEqual(await reset(pending), { error: 'INVALID_RESET_TOKEN' });
  });
});

test('A-09 restricted runtime identity when D12 role QA is on', async () => {
  if (!restricted) return;
  const row = (await runtime.raw('SELECT current_user AS role, session_user AS login')).rows[0];
  assert.deepEqual(row, { role: 'd12_core_runtime', login: 'd12_core_runtime' });
});

test.after(() => Promise.all([db.destroy(), restricted?.destroy()]));
