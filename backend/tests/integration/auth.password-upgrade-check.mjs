import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { BCRYPT_HASH_PREFIX } from '../../src/modules/auth/password.js';

// #158 on real PostgreSQL: a legacy scrypt account is read, then upgraded to bcrypt after a correct login only.
const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-16 password upgrade tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const codes = [];
const base = { jwtSecret: 'a16-ci-secret-not-real-needs-32-bytes!!', verificationCodePepper: 'a16-ci-pepper-not-real', sendVerificationCode: async (message) => codes.push(message) };
const PEPPER = 'a16-ci-password-pepper-not-real-0123456789abcdef';
const legacyService = createAuthService(db, base); // the image before bcrypt: no pepper, scrypt writes
const modernService = createAuthService(db, { ...base, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt' });
const dualReaderService = createAuthService(db, { ...base, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'scrypt' }); // rollback image: reads both, writes scrypt
const password = 'Password1';
const email = () => `a16p-${randomUUID()}@example.test`;
const hashOf = async (address) => (await db('users').where({ email: address }).first('password_hash')).password_hash;

async function legacyAccount(address, pass = password) {
  assert.deepEqual(await legacyService.register({ email: address, password: pass }), { accepted: true });
  assert.deepEqual(await legacyService.verifyEmail({ email: address, password: pass, code: codes.at(-1).code }), { email: address, emailVerified: true });
  assert.match(await hashOf(address), /^scrypt\$/);
}

test.after(async () => { await db.destroy(); });

test('A-16 #158 a wrong password keeps the scrypt hash; a correct one upgrades it once; both services behave as designed', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  await legacyAccount(address);
  const original = await hashOf(address);

  assert.deepEqual(await modernService.login({ email: address, password: 'Wrong-Password1' }), { error: 'UNAUTHORIZED' });
  assert.equal(await hashOf(address), original);

  assert.ok((await modernService.login({ email: address, password })).accessToken);
  const upgraded = await hashOf(address);
  assert.ok(upgraded.startsWith(BCRYPT_HASH_PREFIX));
  assert.ok(upgraded.length <= 255);
  assert.ok((await modernService.login({ email: address, password })).accessToken);
  assert.deepEqual(await modernService.login({ email: address, password: 'Wrong-Password1' }), { error: 'UNAUTHORIZED' });
  assert.equal(await hashOf(address), upgraded, 'a bcrypt hash is not rewritten');

  // Rollback constraint made visible: a legacy-only reader (no pepper) cannot read the new scheme, so a rollback
  // image must stay a dual reader with the same pepper (Role D).
  assert.deepEqual(await legacyService.login({ email: address, password }), { error: 'UNAUTHORIZED' });
});

test('A-16 #158 parallel correct logins change the hash in exactly one row update', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  await legacyAccount(address);
  const changed = [];
  const listener = (response, query) => { if (/^update "users" set "password_hash"/.test(query.sql)) changed.push(Number(response?.rowCount ?? response)); };
  db.on('query-response', listener);
  const results = await Promise.all(Array.from({ length: 6 }, () => modernService.login({ email: address, password })));
  db.removeListener('query-response', listener);
  assert.ok(results.every((result) => result.accessToken), JSON.stringify(results));
  // How many logins still saw the scrypt hash (and so attempted the write) depends on scheduling; the invariant is the sum.
  assert.ok(changed.length >= 1 && changed.length <= 6, 'at least the first login attempted the compare-and-set');
  assert.equal(changed.reduce((sum, count) => sum + count, 0), 1, 'only one of them changed a row');
  assert.ok((await hashOf(address)).startsWith(BCRYPT_HASH_PREFIX));
  assert.ok((await modernService.login({ email: address, password })).accessToken);
});

test('A-16 #158 a password changed while the login ran is never overwritten by the upgrade', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  await legacyAccount(address);
  const { id } = await db('users').where({ email: address }).first('id');
  const racing = Object.assign((table) => db(table), {
    transaction: async (work) => {
      const result = await db.transaction(work);
      await db('users').where({ id }).update({ password_hash: 'scrypt$racing$deadbeef' }); // reset lands before the upgrade write
      return result;
    },
  });
  const racer = createAuthService(racing, { ...base, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt' });
  assert.ok((await racer.login({ email: address, password })).accessToken);
  assert.equal(await hashOf(address), 'scrypt$racing$deadbeef');
});

test('A-16 #158 a real password reset racing the upgrade wins: old password denied, new works, sessions revoked', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  await legacyAccount(address);
  const { id } = await db('users').where({ email: address }).first('id');
  const first = await legacyService.login({ email: address, password });
  assert.ok(first.accessToken);
  const resets = [];
  const resetter = createAuthService(db, { ...base, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt', sendPasswordReset: async (message) => resets.push(message) });
  await resetter.requestPasswordReset({ email: address });
  const token = resets.at(-1).token;
  assert.ok(token, 'reset mail carries a token');
  const racing = Object.assign((table) => db(table), {
    transaction: async (work) => {
      const result = await db.transaction(work);
      assert.deepEqual(await resetter.resetPassword({ token, password: 'New-Password2' }), { passwordReset: true }); // lands before the upgrade write
      return result;
    },
  });
  const racer = createAuthService(racing, { ...base, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt' });
  assert.ok((await racer.login({ email: address, password })).accessToken);
  assert.deepEqual(await modernService.login({ email: address, password }), { error: 'UNAUTHORIZED' });
  assert.ok((await modernService.login({ email: address, password: 'New-Password2' })).accessToken);
  assert.ok((await hashOf(address)).startsWith(BCRYPT_HASH_PREFIX));
  const open = await db('refresh_sessions').where({ user_id: id }).whereNull('revoked_at');
  assert.equal(open.length, 1, 'only the session created after the reset is open');
});

test('A-16 #158 a dual reader with the writer off reads bcrypt rows and writes nothing (rollback image)', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  await legacyAccount(address);
  assert.ok((await modernService.login({ email: address, password })).accessToken); // upgrades to bcrypt
  const stored = await hashOf(address);
  assert.ok((await dualReaderService.login({ email: address, password })).accessToken);
  assert.deepEqual(await dualReaderService.login({ email: address, password: 'Wrong-Password1' }), { error: 'UNAUTHORIZED' });
  assert.equal(await hashOf(address), stored);
  const legacyAddress = email();
  t.after(() => db('users').where({ email: legacyAddress }).del());
  await legacyAccount(legacyAddress);
  const before = await hashOf(legacyAddress);
  assert.ok((await dualReaderService.login({ email: legacyAddress, password })).accessToken);
  assert.equal(await hashOf(legacyAddress), before, 'writer off keeps scrypt');
});

test('A-16 #158 verify-email on a legacy pending account: wrong password spends nothing, right password and code verify, hash untouched', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  assert.deepEqual(await legacyService.register({ email: address, password }), { accepted: true });
  const code = codes.at(-1).code;
  const wrong = code === '000000' ? '111111' : '000000';
  const { id } = await db('users').where({ email: address }).first('id');
  const original = await hashOf(address);

  for (let i = 0; i < 6; i += 1) assert.deepEqual(await modernService.verifyEmail({ email: address, password: 'Wrong-Password1', code }), { error: 'INVALID_CODE' });
  assert.deepEqual(await db('email_verification_tokens').where({ user_id: id }).first('failed_attempts', 'used'), { failed_attempts: 0, used: false });
  assert.deepEqual(await modernService.verifyEmail({ email: address, password, code: wrong }), { error: 'INVALID_CODE' });
  assert.equal((await db('email_verification_tokens').where({ user_id: id }).first('failed_attempts')).failed_attempts, 1);
  assert.deepEqual(await modernService.verifyEmail({ email: address, password, code }), { email: address, emailVerified: true });
  assert.equal(await hashOf(address), original, 'verify-email never rewrites the hash');
});

test('A-16 #158 a new bcrypt account with an exactly 128-character multibyte password keeps every byte significant', async (t) => {
  const address = email();
  t.after(() => db('users').where({ email: address }).del());
  const long = `Aa1${'é'.repeat(125)}`; // 128 characters, 253 bytes
  assert.deepEqual(await modernService.register({ email: address, password: long }), { accepted: true });
  assert.ok((await hashOf(address)).startsWith(BCRYPT_HASH_PREFIX));
  assert.deepEqual(await modernService.verifyEmail({ email: address, password: long, code: codes.at(-1).code }), { email: address, emailVerified: true });
  assert.ok((await modernService.login({ email: address, password: long })).accessToken);
  assert.deepEqual(await modernService.login({ email: address, password: `${long.slice(0, -1)}e` }), { error: 'UNAUTHORIZED' });
});
