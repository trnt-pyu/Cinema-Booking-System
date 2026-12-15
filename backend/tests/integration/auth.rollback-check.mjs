import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') throw new Error('Only cinema_test is allowed');

test('registration rolls back user and verification token when email delivery fails', async (t) => {
  const db = knex({ client: 'pg', connection });
  const email = `rollback-${randomUUID()}@example.test`;
  t.after(async () => {
    try {
      await db('users').where({ email }).del();
    } finally {
      await db.destroy();
    }
  });
  const app = createApp({ database: db });
  const pepper = `test-pepper-${randomUUID()}`;
  let tokenHash;
  app.locals.authService = createAuthService(db, {
    jwtSecret: 'synthetic-a03-ci-secret-not-real-32-bytes',
    verificationCodePepper: pepper,
    sendVerificationCode: async ({ code }) => {
      tokenHash = createHmac('sha256', pepper).update(code).digest('hex');
      throw new Error('SMTP delivery failed');
    },
  });
  const result = await request(app).post('/api/v1/auth/register').send({ email, password: 'Password1' });
  assert.equal(result.status, 202);
  assert.equal(await db('users').where({ email }).first('id'), undefined);
  assert.ok(tokenHash);
  assert.equal(await db('email_verification_tokens').where({ code_hash: tokenHash }).first(), undefined);
});

test('SMTP failure preserves the account and codes for existing registrations', async (t) => {
  const db = knex({ client: 'pg', connection });
  const email = `existing-rollback-${randomUUID()}@example.test`;
  t.after(async () => {
    try {
      await db('users').where({ email }).del();
    } finally {
      await db.destroy();
    }
  });

  const app = createApp({ database: db });
  let code;
  let failDelivery = false;
  const send = async () => {
    if (failDelivery) throw new Error('SMTP delivery failed');
  };
  app.locals.authService = createAuthService(db, {
    verificationCodePepper: 'rollback-test-pepper',
    sendVerificationCode: async (message) => {
      await send();
      code = message.code;
    },
    sendAccountExistsNotice: send,
  });
  const register = (password) => request(app).post('/api/v1/auth/register').send({ email, password });
  assert.equal((await register('Original1Password')).status, 202);
  failDelivery = true;

  const assertRollback = async () => {
    const before = await db('users').where({ email }).first();
    const tokens = () => db('email_verification_tokens').where({ user_id: before.id }).orderBy('id');
    const originalTokens = await tokens();
    const result = await register('Replacement1Password');
    assert.equal(result.status, 202);
    assert.deepEqual(await db('users').where({ email }).first(), before);
    assert.deepEqual(await tokens(), originalTokens);
    return result.body;
  };

  const unverifiedFailure = await assertRollback();
  assert.equal((await request(app).post('/api/v1/auth/verify-email').send({ email, code, password: 'Original1Password' })).status, 200);
  assert.deepEqual(await assertRollback(), unverifiedFailure);
});

test('an SMTP outage gives every account state the same public answer and mutates nothing it should not', async (t) => {
  const db = knex({ client: 'pg', connection });
  const tag = randomUUID();
  const emails = Object.fromEntries(['fresh', 'unverified', 'verified', 'quota', 'staff'].map((name) => [name, `outage-${name}-${tag}@example.test`]));
  t.after(async () => {
    try {
      await db('users').whereIn('email', Object.values(emails)).del();
    } finally {
      await db.destroy();
    }
  });

  const app = createApp({ database: db });
  let failDelivery = false;
  const codes = {};
  const send = async () => {
    if (failDelivery) throw new Error('SMTP delivery failed');
  };
  app.locals.authService = createAuthService(db, {
    verificationCodePepper: 'outage-test-pepper',
    sendVerificationCode: async ({ email, code }) => {
      await send();
      codes[email] = code;
    },
    sendAccountExistsNotice: send,
  });
  const service = app.locals.authService;

  // Setup goes through the service: five HTTP registrations from one IP would reach D-09's rate limit.
  await service.register({ email: emails.unverified, password: 'Original1Password' });
  await service.register({ email: emails.verified, password: 'Original1Password' });
  assert.equal((await service.verifyEmail({ email: emails.verified, code: codes[emails.verified], password: 'Original1Password' })).error, undefined);
  for (let i = 0; i < 3; i += 1) await service.register({ email: emails.quota, password: 'Original1Password' });
  await db('users').insert({ email: emails.staff, password_hash: 'admin-created-hash', role: 'staff', email_verified: false });

  const snapshot = async (email) => {
    const user = await db('users').where({ email }).first();
    return { user, tokens: user ? await db('email_verification_tokens').where({ user_id: user.id }).orderBy('id') : [] };
  };
  const before = Object.fromEntries(await Promise.all(Object.entries(emails).map(async ([name, email]) => [name, await snapshot(email)])));
  failDelivery = true;

  const answers = {};
  for (const [name, email] of Object.entries(emails)) {
    const result = await request(app).post('/api/v1/auth/register').send({ email, password: 'Replacement1Password' });
    answers[name] = { status: result.status, body: { ...result.body, data: { ...result.body.data, email: undefined } } };
  }
  for (const name of Object.keys(emails)) assert.deepEqual(answers[name], answers.fresh, `${name} must answer like a new account`);
  assert.equal(answers.fresh.status, 202);

  assert.equal((await snapshot(emails.fresh)).user, undefined, 'a new account is rolled back');
  for (const name of ['unverified', 'verified', 'quota', 'staff']) {
    assert.deepEqual(await snapshot(emails[name]), before[name], `${name} must not change during the outage`);
  }
});
