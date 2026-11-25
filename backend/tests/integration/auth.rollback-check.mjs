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
