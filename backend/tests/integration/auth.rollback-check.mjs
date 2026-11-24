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
  t.after(async () => { await db('users').where({ email }).del(); await db.destroy(); });
  const app = createApp({ database: db });
  let tokenHash;
  app.locals.authService = createAuthService(db, {
    jwtSecret: 'a03-ci-secret-not-real',
    sendVerificationCode: async ({ code }) => {
      tokenHash = createHmac('sha256', 'a03-ci-secret-not-real').update(code).digest('hex');
      const user = await db('users').where({ email }).first();
      assert.equal(user, undefined); // Uncommitted writes are not visible to another connection.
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
