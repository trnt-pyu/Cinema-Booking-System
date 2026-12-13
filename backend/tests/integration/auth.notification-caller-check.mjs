import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createBusinessNotificationAdapters } from '../../src/modules/notification/business-notification.js';
import { createNotificationClient } from '../../src/modules/notification/notification-client.js';

// #158 / #161 Auth caller: real PostgreSQL + real Express routes + the real signed Notification client (D11), with a
// recording fetch in place of the receiver. Checks post-commit delivery, event IDs, unconfirmed vs known failure,
// the account-exists quota slots, the Staff resend and drain(). No SMTP is configured: REST must never fall back to it.
const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-16 Auth caller tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const created = [];
const calls = [];
let behaviour = () => ({ status: 202 });

async function fetchImpl(url, init) {
  const path = new URL(url).pathname;
  const eventId = init.headers['X-Internal-Event-Id'];
  const call = { path, eventId, body: JSON.parse(init.body), requestId: init.headers['X-Request-Id'] };
  calls.push(call);
  // Post-commit: whatever the call refers to must already be durable and visible to another connection.
  if (path.endsWith('send-verification')) call.tokenRow = await db('email_verification_tokens').where({ id: eventId }).first();
  if (path.endsWith('send-password-reset')) call.resetRow = await db('password_reset_tokens').where({ id: eventId }).first();
  const { status, delayMs, gate } = behaviour(call);
  if (gate) await gate;
  if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  return new Response(status === 202 ? JSON.stringify({ accepted: true }) : '{}', { status, headers: { 'content-type': 'application/json' } });
}

const client = createNotificationClient({
  baseUrl: 'http://notification.invalid',
  apiKey: 'a16-caller-api-key-not-real-0123456789abcdef',
  hmacSecret: 'a16-caller-hmac-secret-not-real-0123456789abcdef',
  identity: { issue: () => 'synthetic-service-token' },
  fetchImpl,
});
const options = {
  jwtSecret: 'synthetic-a16-caller-secret-not-real-32-bytes',
  verificationCodePepper: 'a16-caller-otp-pepper-not-real',
  passwordPepper: 'a16-caller-password-pepper-not-real-0123456789',
};
function appWithRestAuth() {
  const open = { limit: 10_000 };
  const app = createApp({ database: db, notificationClient: client, securityOptions: { register: open, forgotPassword: open, api: open } });
  const notifications = createBusinessNotificationAdapters(client);
  app.locals.authService = createAuthService(db, {
    ...options,
    sendVerificationCode: (m) => notifications.sendVerificationCode(m),
    sendAccountExistsNotice: (m) => notifications.sendAccountExistsNotice(m),
    sendPasswordReset: (m) => notifications.sendPasswordReset(m),
  });
  return app;
}
const app = appWithRestAuth();
const address = () => { const email = `a16n-${randomUUID()}@example.test`; created.push(email); return email; };
const strong = 'Password1-a16-caller';

test.beforeEach(() => { calls.length = 0; behaviour = () => ({ status: 202 }); });
test.after(async () => {
  await db('users').whereIn('email', created).del();
  await db.destroy();
});

test('registration OTP is sent only after commit, with the token ID as event ID and the real expiry', async () => {
  const email = address();
  assert.equal((await request(app).post('/api/v1/auth/register').send({ email, password: strong })).status, 202);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.path, '/internal/v1/notifications/send-verification');
  assert.match(call.eventId, UUID_V4);
  assert.ok(call.tokenRow, 'the code row was committed before the request was made');
  assert.equal(call.tokenRow.user_id, (await db('users').where({ email }).first('id')).id);
  assert.equal(new Date(call.body.expiresAt).getTime(), new Date(call.tokenRow.expires_at).getTime());
  assert.match(call.body.verificationCode, /^\d{6}$/);
  assert.equal(call.tokenRow.code_hash.includes(call.body.verificationCode), false, 'only a hash is stored');
});

test('a known failure voids the code and removes the fresh account; an unconfirmed one keeps both', async () => {
  const rejected = address();
  behaviour = () => ({ status: 400 });
  assert.equal((await request(app).post('/api/v1/auth/register').send({ email: rejected, password: strong })).status, 202);
  assert.equal(await db('users').where({ email: rejected }).first(), undefined, 'a never-sent account is not left behind');

  const unknown = address();
  behaviour = () => ({ status: 503 });
  assert.equal((await request(app).post('/api/v1/auth/register').send({ email: unknown, password: strong })).status, 202);
  const user = await db('users').where({ email: unknown }).first('id');
  assert.ok(user, 'unconfirmed: the account stays');
  const tokens = await db('email_verification_tokens').where({ user_id: user.id });
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].used, false, 'unconfirmed: the code stays valid, it may have been delivered');
  assert.equal(calls.length, 2, 'never retried');
});

test('password reset: token ID is the event ID after commit; unconfirmed leaves both links live, a known failure retires the new one', async () => {
  const email = address();
  await request(app).post('/api/v1/auth/register').send({ email, password: strong });
  await db('users').where({ email }).update({ email_verified: true });
  calls.length = 0;
  assert.equal((await request(app).post('/api/v1/auth/forgot-password').send({ email })).status, 202);
  await app.locals.authService.drain();
  const [first] = calls;
  assert.equal(first.path, '/internal/v1/notifications/send-password-reset');
  assert.ok(first.resetRow, 'the reset row was committed before the request was made');
  assert.match(first.body.resetToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Date(first.body.expiresAt).getTime(), new Date(first.resetRow.expires_at).getTime());
  const userId = first.resetRow.user_id;

  await db('password_reset_tokens').where({ user_id: userId }).update({ created_at: new Date(Date.now() - 120_000) });
  behaviour = () => ({ status: 503 });
  await request(app).post('/api/v1/auth/forgot-password').send({ email });
  await app.locals.authService.drain();
  assert.equal((await db('password_reset_tokens').where({ user_id: userId, used: false })).length, 2, 'unconfirmed: both links stay');

  await db('password_reset_tokens').where({ user_id: userId }).update({ created_at: new Date(Date.now() - 120_000) });
  behaviour = () => ({ status: 400 });
  await request(app).post('/api/v1/auth/forgot-password').send({ email });
  await app.locals.authService.drain();
  assert.equal((await db('password_reset_tokens').where({ id: calls.at(-1).eventId }).first()).used, true, 'known non-delivery retires the new link');
});

test('drain() waits for a slow background reset delivery', async () => {
  const email = address();
  await request(app).post('/api/v1/auth/register').send({ email, password: strong });
  await db('users').where({ email }).update({ email_verified: true });
  behaviour = () => ({ status: 202, delayMs: 400 });
  const started = Date.now();
  assert.equal((await request(app).post('/api/v1/auth/forgot-password').send({ email })).status, 202);
  assert.ok(Date.now() - started < 300, 'the HTTP answer does not wait for the delivery');
  await app.locals.authService.drain();
  assert.ok(Date.now() - started >= 400, 'drain returned only after the delivery settled');
});

test('account-exists notices: at most 3 per window, stable slot IDs, same IDs after a restart', async () => {
  const email = address();
  await request(app).post('/api/v1/auth/register').send({ email, password: strong });
  await db('users').where({ email }).update({ email_verified: true });
  calls.length = 0;
  for (let i = 0; i < 4; i += 1) assert.equal((await request(app).post('/api/v1/auth/register').send({ email, password: strong })).status, 202);
  const notices = calls.filter((call) => call.path.endsWith('send-account-exists'));
  assert.equal(notices.length, 3, 'the fourth request in the window sends nothing');
  assert.equal(new Set(notices.map((call) => call.eventId)).size, 3, 'slots are not merged');
  notices.forEach((call) => { assert.match(call.eventId, UUID_V4); assert.deepEqual(call.body, { email }); });

  const restarted = appWithRestAuth(); // a restart (or a second instance) starts with an empty in-memory slot log
  calls.length = 0;
  await request(restarted).post('/api/v1/auth/register').send({ email, password: strong });
  assert.equal(calls[0].eventId, notices[0].eventId, 'the same slot is the same Notification event, so the receiver dedupes it');
});

test('privileged resend: only unverified non-customer accounts, 3 codes per window, older codes retired', async () => {
  const email = address();
  const [user] = await db('users').insert({ email, password_hash: 'x', role: 'staff', email_verified: false }).returning('id');
  const service = app.locals.authService;
  assert.deepEqual(await service.resendStaffVerification({ userId: randomUUID() }), { error: 'NOT_FOUND' });

  assert.equal((await service.resendStaffVerification({ userId: user.id })).accepted, true);
  assert.ok(calls[0].tokenRow, 'committed before sent');
  assert.equal((await service.resendStaffVerification({ userId: user.id })).accepted, true);
  const live = await db('email_verification_tokens').where({ user_id: user.id, used: false });
  assert.equal(live.length, 1, 'only the newest code is live');
  assert.equal(live[0].id, calls[1].eventId);
  assert.equal((await service.resendStaffVerification({ userId: user.id })).accepted, true);
  assert.deepEqual(await service.resendStaffVerification({ userId: user.id }), { error: 'RATE_LIMITED' });
  assert.equal(calls.length, 3, 'the limited request sent nothing');

  const customer = address();
  const [cust] = await db('users').insert({ email: customer, password_hash: 'x', role: 'customer', email_verified: false }).returning('id');
  assert.deepEqual(await service.resendStaffVerification({ userId: cust.id }), { error: 'NOT_FOUND' });
});

// Role D review (#170): compensation runs under the user lock and never undoes what a concurrent request took over.
const until = async (predicate) => { for (let i = 0; i < 200 && !predicate(); i += 1) await new Promise((resolve) => setTimeout(resolve, 25)); assert.ok(predicate(), 'timed out'); };
const hashOfUser = async (email) => (await db('users').where({ email }).first('password_hash'))?.password_hash;
const liveTokens = (userId) => db('email_verification_tokens').where({ user_id: userId, used: false });

test('concurrent re-registration takes the account over; the first request failing later does not delete it', async () => {
  const email = address();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let n = 0;
  behaviour = () => (n++ === 0 ? { status: 400, gate } : { status: 202 }); // A fails (known) only after B has replaced the account
  const first = request(app).post('/api/v1/auth/register').send({ email, password: 'First1Password-a16' }).then((response) => response);
  await until(() => calls.length === 1);
  assert.equal((await request(app).post('/api/v1/auth/register').send({ email, password: 'Second1Password-a16' })).status, 202);
  const takenOverHash = await hashOfUser(email);
  release();
  assert.equal((await first).status, 202);
  const user = await db('users').where({ email }).first('id', 'password_hash');
  assert.ok(user, 'the replaced account was not deleted');
  assert.equal(user.password_hash, takenOverHash, 'the replacement password was not rolled back');
  const live = await liveTokens(user.id);
  assert.equal(live.length, 1);
  assert.equal(live[0].id, calls[1].eventId, 'only the replacement code is live');
});

test('concurrent re-registration that fails (known) restores the first request, which then succeeds', async () => {
  const email = address();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let n = 0;
  behaviour = () => (n++ === 0 ? { status: 202, gate } : { status: 400 });
  const first = request(app).post('/api/v1/auth/register').send({ email, password: 'First1Password-a16' }).then((response) => response);
  await until(() => calls.length === 1);
  const before = await hashOfUser(email);
  assert.equal((await request(app).post('/api/v1/auth/register').send({ email, password: 'Second1Password-a16' })).status, 202);
  assert.equal(await hashOfUser(email), before, 'the failed replacement was undone');
  release();
  assert.equal((await first).status, 202);
  const user = await db('users').where({ email }).first('id');
  const live = await liveTokens(user.id);
  assert.equal(live.length, 1, 'the first code is live again');
  assert.equal(live[0].id, calls[0].eventId);
  assert.equal((await db('email_verification_tokens').where({ user_id: user.id })).length, 1, 'the never-sent replacement code is gone');
});

test('an unconfirmed (503) or conflicting (409) outcome after a replacement restores nothing and deletes nothing', async () => {
  for (const status of [503, 409]) {
    const email = address();
    behaviour = () => ({ status: 202 });
    await request(app).post('/api/v1/auth/register').send({ email, password: 'First1Password-a16' });
    const before = await hashOfUser(email);
    behaviour = () => ({ status });
    assert.equal((await request(app).post('/api/v1/auth/register').send({ email, password: 'Second1Password-a16' })).status, 202);
    const user = await db('users').where({ email }).first('id', 'password_hash');
    assert.notEqual(user.password_hash, before, `${status}: the replacement stays, the mail may have been sent`);
    assert.equal((await liveTokens(user.id)).length, 1, `${status}: the possibly-delivered code stays live`);
  }
  // A fresh registration with a 409 keeps the account too.
  const email = address();
  behaviour = () => ({ status: 409 });
  await request(app).post('/api/v1/auth/register').send({ email, password: 'First1Password-a16' });
  assert.ok(await db('users').where({ email }).first(), '409 is not a known non-delivery');
});

test('Request ID of the inbound request reaches the signed Notification call, and drain() covers the compensation', async () => {
  const email = address();
  behaviour = () => ({ status: 400 });
  await request(app).post('/api/v1/auth/register').set('X-Request-Id', randomUUID()).send({ email, password: strong });
  assert.match(calls[0].requestId, UUID_V4, 'a server-generated UUIDv4 correlation ID is sent');
  await app.locals.authService.drain();
  assert.equal(await db('users').where({ email }).first(), undefined);
});

// Role D re-review (#170, e08f6bd): no stale OTP/password restore after two failures, no undo of an Admin's update, resend keeps a valid old code.
const gated = () => { let release; const gate = new Promise((resolve) => { release = resolve; }); return { gate, release }; };
const nthBehaviour = (...steps) => { let n = 0; behaviour = () => steps[Math.min(n++, steps.length - 1)]; };

test('A superseded by B and both known-fail: no stale OTP is restored and the unsent account is removed, in both settlement orders', async () => {
  for (const order of ['A-first', 'B-first']) {
    calls.length = 0;
    const email = address();
    const a = gated();
    const b = gated();
    nthBehaviour({ status: 400, gate: a.gate }, { status: 400, gate: b.gate });
    const first = request(app).post('/api/v1/auth/register').send({ email, password: 'First1Password-a16' }).then((response) => response);
    await until(() => calls.length === 1);
    const second = request(app).post('/api/v1/auth/register').send({ email, password: 'Second1Password-a16' }).then((response) => response);
    await until(() => calls.length === 2);
    const [early, late] = order === 'A-first' ? [a, b] : [b, a];
    early.release();
    await new Promise((resolve) => setTimeout(resolve, 150));
    late.release();
    assert.equal((await first).status, 202);
    assert.equal((await second).status, 202);
    await app.locals.authService.drain();
    assert.equal(await db('users').where({ email }).first(), undefined, `${order}: nothing was delivered, so no account is left behind`);
  }
});

test('an Admin update during delivery makes the account theirs: a known failure neither deletes it nor restores the old password', async () => {
  const service = app.locals.authService;
  // Fresh Staff created by an Admin, then an Admin PATCH (role + authorization_version + updated_at) lands while the mail is in flight.
  const staff = address();
  const hold = gated();
  nthBehaviour({ status: 400, gate: hold.gate });
  const creating = service.createStaff({ email: staff, password: 'Staff1Password-a16', cinemaIds: [] });
  await until(() => calls.length === 1);
  await db('users').where({ email: staff }).update({ role: 'manager', authorization_version: db.raw('authorization_version + 1'), updated_at: new Date(Date.now() + 5) });
  hold.release();
  assert.deepEqual(await creating, { error: 'NOTIFICATION_UNAVAILABLE' });
  const kept = await db('users').where({ email: staff }).first('id', 'role');
  assert.equal(kept?.role, 'manager', 'the Admin-updated account was not deleted');
  assert.equal((await liveTokens(kept.id)).length, 0, 'only our never-sent code was voided');

  // Replacement of an unverified customer, then any Admin write while the replacement mail is in flight.
  const customer = address();
  behaviour = () => ({ status: 202 });
  await request(app).post('/api/v1/auth/register').send({ email: customer, password: 'First1Password-a16' });
  const second = gated();
  nthBehaviour({ status: 400, gate: second.gate });
  calls.length = 0;
  const replacing = request(app).post('/api/v1/auth/register').send({ email: customer, password: 'Second1Password-a16' }).then((response) => response);
  await until(() => calls.length === 1);
  const replacedHash = await hashOfUser(customer);
  await db('users').where({ email: customer }).update({ updated_at: new Date(Date.now() + 5) });
  second.release();
  assert.equal((await replacing).status, 202);
  await service.drain();
  assert.equal(await hashOfUser(customer), replacedHash, 'the account was not rolled back over the Admin update');
});

test('privileged resend: a known failure gives back a still-valid old code, keeps the quota, an expired one stays retired, unconfirmed keeps the new one', async () => {
  const email = address();
  const [user] = await db('users').insert({ email, password_hash: 'x', role: 'staff', email_verified: false }).returning('id');
  const service = app.locals.authService;
  behaviour = () => ({ status: 202 });
  assert.equal((await service.resendStaffVerification({ userId: user.id })).accepted, true);
  const first = calls[0].eventId;

  behaviour = () => ({ status: 400 });
  assert.equal((await service.resendStaffVerification({ userId: user.id })).error, 'NOTIFICATION_UNAVAILABLE');
  let live = await liveTokens(user.id);
  assert.deepEqual(live.map((token) => token.id), [first], 'the delivered old code works again; the never-sent one is gone');
  const second = calls[1].eventId;
  assert.equal((await db('email_verification_tokens').where({ id: second }).first()).used, true, 'voided, not deleted: it still counts toward the quota');

  await db('email_verification_tokens').where({ id: first }).update({ expires_at: new Date(Date.now() - 1000) });
  behaviour = () => ({ status: 400 });
  assert.equal((await service.resendStaffVerification({ userId: user.id })).error, 'NOTIFICATION_UNAVAILABLE');
  assert.equal((await liveTokens(user.id)).length, 0, 'an expired old code is not brought back');

  assert.deepEqual(await service.resendStaffVerification({ userId: user.id }), { error: 'RATE_LIMITED' }, 'failed attempts count: 3 codes in the window');

  const other = address();
  const [user2] = await db('users').insert({ email: other, password_hash: 'x', role: 'staff', email_verified: false }).returning('id');
  behaviour = () => ({ status: 202 });
  await service.resendStaffVerification({ userId: user2.id });
  const old = calls.at(-1).eventId;
  behaviour = () => ({ status: 503 });
  assert.equal((await service.resendStaffVerification({ userId: user2.id })).unconfirmed, true);
  live = await liveTokens(user2.id);
  assert.deepEqual(live.map((token) => token.id), [calls.at(-1).eventId], 'unconfirmed: the possibly-delivered new code stays live, the old one stays retired');
  assert.notEqual(live[0].id, old);
});

test('two overlapping replacements of an existing unverified account both known-fail: the original password and delivered code come back in every settlement order, and an Admin update in between is not overwritten', async () => {
  for (const order of ['A-first', 'B-first']) {
    calls.length = 0;
    behaviour = () => ({ status: 202 });
    const email = address();
    await request(app).post('/api/v1/auth/register').send({ email, password: 'Original1Password-a16' });
    const original = await db('users').where({ email }).first('id', 'password_hash');
    const originalCode = calls[0].eventId;
    calls.length = 0;

    const gates = [gated(), gated(), gated()];
    nthBehaviour(...gates.map((g) => ({ status: 400, gate: g.gate })));
    const count = 2; // the per-email quota (3 codes per 15 min, original included) allows no deeper chain
    const pending = [];
    for (let i = 0; i < count; i += 1) {
      pending.push(request(app).post('/api/v1/auth/register').send({ email, password: `Replace${i}Password-a16` }).then((response) => response));
      await until(() => calls.length === i + 1);
    }
    const sequence = order === 'A-first' ? [0, 1] : [1, 0];
    for (const index of sequence) {
      gates[index].release();
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    for (const response of await Promise.all(pending)) assert.equal(response.status, 202);
    await app.locals.authService.drain();
    const after = await db('users').where({ email }).first('id', 'password_hash');
    assert.equal(after.password_hash, original.password_hash, `${order}: original password restored`);
    assert.deepEqual((await liveTokens(original.id)).map((token) => token.id), [originalCode], `${order}: only the delivered original code is live`);
    assert.equal((await db('email_verification_tokens').where({ user_id: original.id })).length, 1, `${order}: never-sent codes are gone`);
  }

  // An Admin update between the two failures is theirs: nothing is rolled back over it.
  calls.length = 0;
  behaviour = () => ({ status: 202 });
  const email = address();
  await request(app).post('/api/v1/auth/register').send({ email, password: 'Original1Password-a16' });
  calls.length = 0;
  const gates = [gated(), gated()];
  nthBehaviour(...gates.map((g) => ({ status: 400, gate: g.gate })));
  const first = request(app).post('/api/v1/auth/register').send({ email, password: 'ReplaceA1Password-a16' }).then((response) => response);
  await until(() => calls.length === 1);
  const second = request(app).post('/api/v1/auth/register').send({ email, password: 'ReplaceB1Password-a16' }).then((response) => response);
  await until(() => calls.length === 2);
  gates[0].release();
  await new Promise((resolve) => setTimeout(resolve, 150));
  await db('users').where({ email }).update({ role: 'manager', authorization_version: db.raw('authorization_version + 1'), updated_at: new Date(Date.now() + 5) });
  const changedHash = await hashOfUser(email);
  gates[1].release();
  await Promise.all([first, second]);
  await app.locals.authService.drain();
  const kept = await db('users').where({ email }).first('role', 'password_hash');
  assert.equal(kept.role, 'manager');
  assert.equal(kept.password_hash, changedHash, 'the Admin-updated account was not rolled back');
});


// D12-owned caller wiring regression, in the same restricted Core database suite.
// No direct helper call: exercise the real Auth service + signed client outcome.
test('overlapping privileged resends both known-fail: original code only, quota preserved, both settlement orders', async () => {
  const service = app.locals.authService;
  for (const order of ['A-first','B-first']) {
    calls.length = 0;
    behaviour = () => ({ status: 202 });
    const email = address();
    const [user] = await db('users').insert({ email, password_hash: 'fixture-hash', role: 'staff', email_verified: false }).returning('id');
    assert.equal((await service.resendStaffVerification({ userId: user.id })).accepted, true);
    const original = calls[0].eventId;
    calls.length = 0;
    const a = gated(), b = gated();
    nthBehaviour({ status: 400, gate: a.gate }, { status: 400, gate: b.gate });
    const first = service.resendStaffVerification({ userId: user.id });
    await until(() => calls.length === 1);
    const second = service.resendStaffVerification({ userId: user.id });
    await until(() => calls.length === 2);
    try {
      if (order === 'A-first') { a.release(); assert.equal((await first).error, 'NOTIFICATION_UNAVAILABLE'); b.release(); }
      else { b.release(); assert.equal((await second).error, 'NOTIFICATION_UNAVAILABLE'); a.release(); }
      const results = await Promise.all([first,second]);
      assert.ok(results.every(result => result.error === 'NOTIFICATION_UNAVAILABLE' && result.unconfirmed === false));
      assert.deepEqual((await liveTokens(user.id)).map(row => row.id), [original]);
      assert.equal((await db('email_verification_tokens').where({ user_id:user.id })).length, 3);
      assert.deepEqual(await service.resendStaffVerification({ userId:user.id }), {error:'RATE_LIMITED'});
    } finally { a.release(); b.release(); await Promise.allSettled([first,second]); await service.drain(); }
  }
});

test('customer replacement does not restore the pre-Admin identity across a failed predecessor', async () => {
  const service = app.locals.authService;
  const email = address();
  behaviour = () => ({ status: 202 });
  await service.register({ email, password:'Original1Password-a16' });
  const user = await db('users').where({email}).first('id','password_hash');
  calls.length = 0;
  const a = gated(), b = gated();
  nthBehaviour({status:400,gate:a.gate},{status:400,gate:b.gate});
  const first = service.register({email,password:'ReplaceA1Password-a16'});
  await until(() => calls.length === 1);
  const hashA = await hashOfUser(email);
  // Admin changes identity between the two issuances. The second replacement
  // may restore the immediate hash but may not traverse the first snapshot.
  const updatedAt = new Date(Date.now()+1000);
  await db('users').where({id:user.id}).update({authorization_version:1,updated_at:updatedAt});
  const second = service.register({email,password:'ReplaceB1Password-a16'});
  await until(() => calls.length === 2);
  try {
    a.release(); await first;
    b.release(); await second;
    const state = await db('users').where({id:user.id}).first('password_hash','authorization_version','updated_at');
    assert.equal(state.password_hash,hashA);
    assert.notEqual(state.password_hash,user.password_hash);
    assert.equal(state.authorization_version,1);
    assert.equal(state.updated_at.getTime(),updatedAt.getTime());
    assert.equal((await liveTokens(user.id)).length,0);
  } finally {a.release();b.release();await Promise.allSettled([first,second]);await service.drain();}
});
