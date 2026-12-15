import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-03 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const delivered = [];
const notices = [];
const cleanup = [];
const origin = 'http://localhost:5173';
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const app = createApp({ database: db });
app.locals.authService = createAuthService(db, {
  jwtSecret: 'synthetic-a03-ci-secret-not-real-32-bytes',
  verificationCodePepper: 'a03-ci-pepper-not-real',
  sendVerificationCode: async (message) => delivered.push(message),
  sendAccountExistsNotice: async (message) => notices.push(message),
});

test('A-03 register -> verify -> login -> refresh -> logout on PostgreSQL', async (t) => {
  const email = `a03-${randomUUID()}@example.test`;
  const attackerPassword = 'Password1';
  const password = 'Different1Password';
  t.after(async () => {
    await db('users').whereIn('email', [email, ...cleanup]).del();
    await db.destroy();
  });

  const register = await request(app).post('/api/v1/auth/register').send({ email, password: attackerPassword });
  assert.equal(register.status, 202);
  assert.ok(!('userId' in register.body.data));
  assert.ok(!('emailVerified' in register.body.data));
  assert.ok(!('password_hash' in register.body.data));
  assert.ok(!('code' in register.body.data));
  assert.ok(!('code_hash' in register.body.data));

  const { id: userId } = await db('users').where({ email }).first('id');

  // #110: registering an unverified email again answers exactly like the first call,
  // replaces the password and invalidates the original code.
  const repeatUnverified = await request(app).post('/api/v1/auth/register').send({ email, password });
  assert.equal(repeatUnverified.status, 202);
  assert.deepEqual(repeatUnverified.body, register.body);
  assert.equal(delivered.length, 2);
  assert.equal((await db('email_verification_tokens').where({ user_id: userId })).length, 2);
  const oldCode = await request(app).post('/api/v1/auth/verify-email').send({ email, code: delivered[0].code, password });
  assert.equal(oldCode.status, 400);
  assert.equal(oldCode.body.error.code, 'INVALID_CODE');

  const earlyLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
  assert.equal(earlyLogin.status, 403);
  assert.equal(earlyLogin.body.error.code, 'EMAIL_NOT_VERIFIED');

  const code = delivered.at(-1).code;
  const badCode = await request(app).post('/api/v1/auth/verify-email').send({ email, code: code === '000000' ? '000001' : '000000', password });
  assert.equal(badCode.status, 400);

  await db('email_verification_tokens').where({ user_id: userId }).update({ expires_at: new Date(Date.now() - 1000) });
  const expired = await request(app).post('/api/v1/auth/verify-email').send({ email, code, password });
  assert.equal(expired.status, 400);
  assert.equal(expired.body.error.code, 'INVALID_CODE');
  await db('email_verification_tokens').where({ user_id: userId }).update({ expires_at: new Date(Date.now() + 60000) });
  const verify = await request(app).post('/api/v1/auth/verify-email').send({ email, code, password });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.emailVerified, true);

  const attackerLogin = await request(app).post('/api/v1/auth/login').set('Origin', origin)
    .send({ email, password: attackerPassword });
  assert.equal(attackerLogin.status, 401);

  const verifiedAccount = await db('users').where({ id: userId }).first();
  // #110: a verified owner gets a notice instead of a code; the response is unchanged and nothing is created or reset.
  const tokenCount = (await db('email_verification_tokens').where({ user_id: userId })).length;
  const repeatVerified = await request(app).post('/api/v1/auth/register').send({ email, password: 'Another1Password' });
  assert.equal(repeatVerified.status, 202);
  assert.deepEqual(repeatVerified.body, register.body);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].email, email);
  assert.match(notices[0].eventId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'a stable UUIDv4 quota-slot event ID');
  assert.equal(delivered.length, 2);
  assert.equal((await db('email_verification_tokens').where({ user_id: userId })).length, tokenCount);
  assert.equal((await db('users').where({ email })).length, 1);
  assert.deepEqual(await db('users').where({ id: userId }).first(), verifiedAccount);
  assert.equal((await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'Another1Password' })).status, 401);
  const reusedCode = await request(app).post('/api/v1/auth/verify-email').send({ email, code, password });
  assert.equal(reusedCode.status, 400);
  assert.equal(reusedCode.body.error.code, 'INVALID_CODE');

  const login = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
  assert.equal(login.status, 200);
  assert.ok(login.body.data.accessToken);
  assert.ok(cookieOf(login));
  assert.equal(login.body.data.refreshToken, undefined);
  assert.ok(!('password_hash' in login.body.data));
  assert.ok(!('sessionId' in login.body.data));

  const wrongPassword = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'WrongPassword1' });
  assert.equal(wrongPassword.status, 401);

  const refresh = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', login.body.data.userId);
  assert.equal(refresh.status, 200);
  assert.ok(cookieOf(refresh));
  assert.equal(refresh.body.data.refreshToken, undefined);

  const logout = await request(app).post('/api/v1/auth/logout').set('Origin', origin).set('Cookie', cookieOf(refresh)).set('X-Session-User', login.body.data.userId);
  assert.equal(logout.status, 200);
  assert.equal(logout.body.data.loggedOut, true);

  const reuse = await request(app).post('/api/v1/auth/refresh').set('Origin', origin).set('Cookie', cookieOf(login)).set('X-Session-User', login.body.data.userId);
  assert.equal(reuse.status, 401);

  // Calls the service directly: five HTTP registers from one IP would hit the D-09 rate limit.
  await t.test('public register never changes an unverified privileged account', async () => {
    for (const role of ['staff', 'manager', 'admin']) {
      const privileged = `a03-${role}-${randomUUID()}@example.test`;
      cleanup.push(privileged);
      const [{ id }] = await db('users').insert({ email: privileged, password_hash: 'admin-set-hash', role, email_verified: false }).returning('id');
      const before = delivered.length;
      assert.deepEqual(await app.locals.authService.register({ email: privileged, password: 'Attacker1Password' }), { accepted: true });
      assert.equal(delivered.length, before);
      assert.equal((await db('users').where({ id }).first()).password_hash, 'admin-set-hash');
      assert.equal((await db('email_verification_tokens').where({ user_id: id })).length, 0);
    }
  });

  await t.test('verification requires the mailbox code and the current registration password', async () => {
    const service = app.locals.authService;
    const registerBoth = async () => {
      const target = `a03-replaced-${randomUUID()}@example.test`;
      cleanup.push(target);
      assert.deepEqual(await service.register({ email: target, password }), { accepted: true });
      assert.deepEqual(await service.register({ email: target, password: attackerPassword }), { accepted: true });
      const message = delivered.at(-1);
      assert.equal(message.email, target);
      return { target, code: message.code };
    };
    const verifyTarget = (target, code, password) => request(app).post('/api/v1/auth/verify-email')
      .send({ email: target, code, password });

    const { target, code } = await registerBoth();
    const user = await db('users').where({ email: target }).first();
    const unusedToken = () => db('email_verification_tokens').where({ user_id: user.id, used: false }).first();
    const pending = await unusedToken();
    assert.ok(pending);
    const badPassword = await verifyTarget(target, code, password);
    const badCode = await verifyTarget(target, code === '000000' ? '000001' : '000000', attackerPassword);
    assert.equal(badPassword.status, 400);
    assert.equal(badCode.status, 400);
    assert.equal(badCode.body.error.code, 'INVALID_CODE');
    assert.deepEqual(badPassword.body, badCode.body);
    // A wrong code is counted (#140) but must not consume or change the live code; a wrong password with the right code is not counted.
    assert.deepEqual(await unusedToken(), { ...pending, failed_attempts: pending.failed_attempts + 1 });
    assert.equal((await db('users').where({ id: user.id }).first()).email_verified, false);

    // A separate account demonstrates the positive case. This test supplies the
    // mailbox code to the attacker, whose password matches the current hash.
    // Successful verification would prevent another public password replacement.
    const control = await registerBoth();
    assert.equal((await verifyTarget(control.target, control.code, attackerPassword)).status, 200);

    assert.deepEqual(await service.register({ email: target, password }), { accepted: true });
    assert.equal(delivered.at(-1).email, target);
    const recoveryCode = delivered.at(-1).code;
    const replacedPassword = await verifyTarget(target, recoveryCode, attackerPassword);
    assert.equal(replacedPassword.status, 400);
    assert.deepEqual(replacedPassword.body, badCode.body);
    const recovered = await verifyTarget(target, recoveryCode, password);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.data.emailVerified, true);
    assert.deepEqual(await service.login({ email: target, password: attackerPassword }), { error: 'UNAUTHORIZED' });
    assert.ok((await service.login({ email: target, password })).accessToken);
  });

  await t.test('an unverified email gets at most three codes per 15 minutes', async () => {
    const limited = `a03-limit-${randomUUID()}@example.test`;
    cleanup.push(limited);
    const service = app.locals.authService;
    for (let i = 0; i < 5; i += 1) {
      assert.deepEqual(await service.register({ email: limited, password: `Attempt${i}Password` }), { accepted: true });
    }
    const user = await db('users').where({ email: limited }).first();
    assert.equal((await db('email_verification_tokens').where({ user_id: user.id })).length, 3);
    assert.equal(delivered.filter((message) => message.email === limited).length, 3);
    // The fourth and fifth calls changed nothing, so the last accepted password is the third one.
    const [, salt, digest] = user.password_hash.split('$');
    assert.equal(crypto.scryptSync('Attempt2Password', salt, 64).toString('hex'), digest);
  });

  await t.test('the verification quota counts recent tokens for the same user, including used tokens', async () => {
    const limited = `a03-window-${randomUUID()}@example.test`;
    const other = `a03-other-${randomUUID()}@example.test`;
    cleanup.push(limited, other);
    const initialPasswordHash = 'initial-hash';
    await db('users').insert([limited, other].map((email) => ({
      email,
      password_hash: initialPasswordHash,
      role: 'customer',
      email_verified: false,
    })));
    const { id } = await db('users').where({ email: limited }).first('id');
    const { id: otherId } = await db('users').where({ email: other }).first('id');

    const now = Date.now();
    const old = new Date(now - 16 * 60 * 1000);
    const recent = new Date(now - 60 * 1000);
    await db('email_verification_tokens').insert([
      ...Array(3).fill({ user_id: id, created_at: old, used: false }),
      ...Array(2).fill({ user_id: id, created_at: recent, used: true }),
      ...Array(3).fill({ user_id: otherId, created_at: recent, used: false }),
    ].map((token) => ({
      ...token,
      code_hash: crypto.createHash('sha256').update(randomUUID()).digest('hex'),
      expires_at: new Date(now + 60 * 1000),
    })));

    const service = app.locals.authService;
    const before = delivered.length;
    const tokens = () => db('email_verification_tokens').where({ user_id: id });
    assert.equal((await tokens()).length, 5);
    assert.deepEqual(await service.register({ email: limited, password }), { accepted: true });
    assert.equal(delivered.length, before + 1);
    assert.equal(delivered.at(-1).email, limited);
    const { password_hash: replacementHash } = await db('users').where({ id }).first('password_hash');
    const [, salt, digest] = replacementHash.split('$');
    assert.equal(crypto.scryptSync(password, salt, 64).toString('hex'), digest);
    assert.equal((await tokens()).length, 6);
    assert.equal((await tokens().where('created_at', '>', new Date(now - 15 * 60 * 1000))).length, 3);

    assert.deepEqual(await service.register({ email: limited, password: attackerPassword }), { accepted: true });
    assert.equal(delivered.length, before + 1);
    assert.equal((await db('users').where({ id }).first('password_hash')).password_hash, replacementHash);
    assert.equal((await tokens()).length, 6);
  });
});
