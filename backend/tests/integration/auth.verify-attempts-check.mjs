import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-16 verification attempt tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const codes = [];
const service = createAuthService(db, {
  jwtSecret: 'a16-ci-secret-not-real',
  verificationCodePepper: 'a16-ci-pepper-not-real',
  sendVerificationCode: async (message) => codes.push(message),
});
const password = 'Password1';

test('A-16 #140 wrong codes void the live code after 5 attempts, also under parallel guesses', async (t) => {
  const email = `a16-${randomUUID()}@example.test`;
  t.after(async () => {
    await db('users').whereIn('email', [email]).del();
    await db.destroy();
  });
  assert.deepEqual(await service.register({ email, password }), { accepted: true });
  const code = codes.at(-1).code;
  const wrong = code === '000000' ? '111111' : '000000';
  const { id: userId } = await db('users').where({ email }).first('id');

  const results = await Promise.all(Array.from({ length: 12 }, () => service.verifyEmail({ email, password, code: wrong })));
  assert.ok(results.every((result) => result.error === 'INVALID_CODE'));

  const token = await db('email_verification_tokens').where({ user_id: userId }).first('failed_attempts', 'used');
  assert.equal(token.failed_attempts, 5, 'the lock serialises guesses, so extra attempts do not keep counting');
  assert.equal(token.used, true);
  assert.deepEqual(await service.verifyEmail({ email, password, code }), { error: 'INVALID_CODE' });
  assert.equal((await db('users').where({ id: userId }).first('email_verified')).email_verified, false);

  // A fresh code works again.
  await service.register({ email, password });
  assert.deepEqual(await service.verifyEmail({ email, password, code: codes.at(-1).code }), { email, emailVerified: true });
});
