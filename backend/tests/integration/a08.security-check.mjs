import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-08 tests require cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
let code;
app.locals.authService = createAuthService(db, {
  jwtSecret: TEST_JWT_SECRET,
  sendVerificationCode: async (message) => { code = message.code; },
});
const origin = 'http://localhost:5173';
const password = 'Password1';

function assertNoSecrets(response, ...values) {
  const body = JSON.stringify(response.body);
  assert.doesNotMatch(
    body,
    /password|token_?hash|code_?hash|refreshToken|scrypt\$|stack|select |insert /i,
  );
  for (const value of [TEST_JWT_SECRET, ...values]) {
    assert.ok(!body.includes(value), 'secret value in response body');
  }
}

test('A-08 secret leakage, injection and stored XSS on PostgreSQL', async (t) => {
  const email = `a08-${randomUUID()}@example.test`;
  const adminId = randomUUID();
  const cinemaName = `<img src=x onerror=alert(1)> ${randomUUID()}`;
  t.after(async () => {
    await db('cinemas').where({ name: cinemaName }).del();
    await db('users').where({ email }).orWhere({ id: adminId }).del();
    await db.destroy();
  });
  await db('users').insert({
    id: adminId,
    email: `${adminId}@example.test`,
    password_hash: 'test',
    role: 'admin',
    email_verified: true,
  });
  const admin = bearer({ userId: adminId, role: 'admin' });

  await t.test('auth and user responses expose no secrets and storage holds only hashes', async () => {
    const register = await request(app).post('/api/v1/auth/register').send({ email, password });
    assert.equal(register.status, 201);
    assertNoSecrets(register, password, code);
    const stored = await db('users').where({ email }).first();
    assert.ok(!stored.password_hash.includes(password));
    const verification = await db('email_verification_tokens')
      .where({ user_id: stored.id })
      .first();
    assert.notEqual(verification.code_hash, code);
    assert.equal(
      (await request(app).post('/api/v1/auth/verify-email').send({ email, code })).status,
      200,
    );

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    assert.equal(login.status, 200);
    const refreshToken = login.headers['set-cookie'][0].split(';')[0].split('=')[1];
    assertNoSecrets(login, password, refreshToken);
    const session = await db('refresh_sessions').where({ user_id: stored.id }).first();
    assert.equal(session.token_hash, createHash('sha256').update(refreshToken).digest('hex'));

    const me = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    assert.equal(me.status, 200);
    assertNoSecrets(me, stored.password_hash);
    const users = await request(app).get('/api/v1/admin/users').set('Authorization', admin);
    assert.equal(users.status, 200);
    assertNoSecrets(users, stored.password_hash);

    const wrongPassword = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password: 'Wrong-password1' });
    const unknownEmail = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: `x-${email}`, password });
    assert.equal(wrongPassword.status, 401);
    assert.deepEqual(unknownEmail.body, wrongPassword.body);
  });

  await t.test('injection payloads are treated as data', async () => {
    const post = (body) => request(app).post('/api/v1/auth/login').set('Origin', origin).send(body);
    assert.equal((await post({ email: "' OR 1=1 --", password })).status, 400);
    assert.equal((await post({ email: { $ne: null }, password })).status, 400);
    assert.equal((await post({ email, password: "' OR '1'='1" })).status, 401);
    for (const q of ["' OR '1'='1", "'; DROP TABLE users; --"]) {
      const search = await request(app).get('/api/v1/cinemas').query({ q });
      assert.equal(search.status, 200);
      assert.equal(search.body.pagination.total, 0);
    }
    const badId = await request(app)
      .patch(`/api/v1/admin/users/${encodeURIComponent("1' OR '1'='1")}`)
      .set('Authorization', admin)
      .send({ role: 'admin' });
    assert.equal(badId.status, 400);
    assert.ok(await db('users').where({ email }).first(), 'users table must survive');
  });

  await t.test('stored markup is returned as inert JSON', async () => {
    const created = await request(app)
      .post('/api/v1/cinemas')
      .set('Authorization', admin)
      .send({ name: cinemaName, address: 'A08' });
    assert.equal(created.status, 201);
    const read = await request(app).get(`/api/v1/cinemas/${created.body.data.id}`);
    assert.equal(read.body.data.name, cinemaName);
    assert.match(read.headers['content-type'], /^application\/json/);
    assert.equal(read.headers['x-content-type-options'], 'nosniff');
    assert.match(read.headers['content-security-policy'], /script-src 'self'/);
  });
});
