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
    jwtSecret: 'a03-ci-secret-not-real',
    verificationCodePepper: pepper,
    sendVerificationCode: async ({ code }) => {
      tokenHash = createHmac('sha256', pepper).update(code).digest('hex');
      throw new Error('SMTP delivery failed');
    },
  });
  const result = await request(app).post('/api/v1/auth/register').send({ email, password: 'Password1' });
  assert.equal(result.status, 503);
  assert.equal(result.body.error.code, 'NOTIFICATION_UNAVAILABLE');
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
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'NOTIFICATION_UNAVAILABLE');
    assert.deepEqual(await db('users').where({ email }).first(), before);
    assert.deepEqual(await tokens(), originalTokens);
    return result.body;
  };

  const unverifiedFailure = await assertRollback();
  assert.equal((await request(app).post('/api/v1/auth/verify-email').send({ email, code, password: 'Original1Password' })).status, 200);
  assert.deepEqual(await assertRollback(), unverifiedFailure);
});
