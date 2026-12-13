import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { BCRYPT_HASH_PREFIX } from '../../src/modules/auth/password.js';

// #158 (Role D): real HTTP + PostgreSQL profile with the dual reader and the bcrypt writer on (synthetic pepper):
// register -> OTP -> login -> reset -> refresh/revoke, then a wrong configuration answers the same for every email.
const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-16 password runtime tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const origin = 'http://localhost:5173';
const PEPPER = 'a16-runtime-password-pepper-not-real-0123456789abcdef';
const mails = [];
const resets = [];
const base = {
  jwtSecret: 'synthetic-a16-runtime-secret-not-real-32-bytes',
  verificationCodePepper: 'a16-runtime-otp-pepper-not-real',
  sendVerificationCode: async (message) => mails.push(message),
  sendAccountExistsNotice: async () => {},
  sendPasswordReset: async (message) => resets.push(message),
};
const appFor = (options) => {
  const app = createApp({ database: db });
  app.locals.authService = createAuthService(db, { ...base, ...options });
  return app;
};
const dualApp = appFor({ passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt' });
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const created = [];

test.after(async () => {
  await db('users').whereIn('email', created).del();
  await db.destroy();
});

test('A-16 #158 runtime: register -> OTP -> login -> reset -> refresh/revoke with bcrypt writes', async () => {
  const address = `a16r-${randomUUID()}@example.test`;
  created.push(address);
  const password = `Aa1${'é'.repeat(125)}`; // exactly 128 characters, 253 bytes
  assert.equal(password.length, 128);
  assert.equal((await request(dualApp).post('/api/v1/auth/register').send({ email: address, password })).status, 202);
  assert.equal((await db('users').where({ email: address }).first('password_hash')).password_hash.startsWith(BCRYPT_HASH_PREFIX), true);
  assert.equal((await request(dualApp).post('/api/v1/auth/verify-email').send({ email: address, code: mails.at(-1).code, password })).status, 200);

  const login = await request(dualApp).post('/api/v1/auth/login').set('Origin', origin).send({ email: address, password });
  assert.equal(login.status, 200);
  assert.equal((await request(dualApp).post('/api/v1/auth/login').set('Origin', origin).send({ email: address, password: password.slice(0, -1) + 'e' })).status, 401);

  assert.equal((await request(dualApp).post('/api/v1/auth/forgot-password').send({ email: address })).status, 202);
  const next = 'New-Password2';
  assert.equal((await request(dualApp).post('/api/v1/auth/reset-password').send({ token: resets.at(-1).token, password: next })).status, 200);
  assert.equal((await request(dualApp).post('/api/v1/auth/login').set('Origin', origin).send({ email: address, password })).status, 401);
  const again = await request(dualApp).post('/api/v1/auth/login').set('Origin', origin).send({ email: address, password: next });
  assert.equal(again.status, 200);
  const stale = await request(dualApp).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', login.body.data.userId);
  assert.equal(stale.status, 401, 'the session from before the reset was revoked');
  const fresh = await request(dualApp).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(again)).set('X-Session-User', again.body.data.userId);
  assert.equal(fresh.status, 200);
});

test('A-16 #158 runtime: a dual reader without a pepper answers 503 for unknown, legacy and bcrypt emails, with no writes', async () => {
  const legacyAddress = `a16r-${randomUUID()}@example.test`;
  const modernAddress = `a16r-${randomUUID()}@example.test`;
  created.push(legacyAddress, modernAddress);
  const legacyApp = appFor({});
  const password = 'Password1';
  await request(legacyApp).post('/api/v1/auth/register').send({ email: legacyAddress, password });
  await request(legacyApp).post('/api/v1/auth/verify-email').send({ email: legacyAddress, code: mails.at(-1).code, password });
  await request(dualApp).post('/api/v1/auth/register').send({ email: modernAddress, password });
  const hashes = async () => (await db('users').whereIn('email', [legacyAddress, modernAddress]).orderBy('email').select('email', 'password_hash'));
  const mailsBefore = mails.length;
  const [tokensBefore, sessionsBefore, hashesBefore] = [await db('email_verification_tokens').count(), await db('refresh_sessions').count(), await hashes()];

  const broken = appFor({ passwordHashRead: 'dual', passwordHashWrite: 'bcrypt', passwordPepper: '' });
  const answers = [];
  for (const email of [`unknown-${randomUUID()}@example.test`, legacyAddress, modernAddress]) {
    answers.push((await request(broken).post('/api/v1/auth/login').set('Origin', origin).send({ email, password })).body);
    answers.push((await request(broken).post('/api/v1/auth/verify-email').send({ email, code: '123456', password })).body);
    answers.push((await request(broken).post('/api/v1/auth/register').send({ email, password })).body);
  }
  const statuses = new Set();
  for (const email of [`unknown-${randomUUID()}@example.test`, legacyAddress, modernAddress]) {
    statuses.add((await request(broken).post('/api/v1/auth/login').set('Origin', origin).send({ email, password })).status);
  }
  assert.deepEqual([...statuses], [503]);
  assert.ok(answers.every((body) => body.error.code === 'AUTH_NOT_CONFIGURED'), JSON.stringify(answers));
  assert.equal(mails.length, mailsBefore, 'no OTP mail');
  assert.deepEqual(await db('email_verification_tokens').count(), tokensBefore);
  assert.deepEqual(await db('refresh_sessions').count(), sessionsBefore);
  assert.deepEqual(await hashes(), hashesBefore);
});
