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
  const call = { path, eventId, body: JSON.parse(init.body) };
  calls.push(call);
  // Post-commit: whatever the call refers to must already be durable and visible to another connection.
  if (path.endsWith('send-verification')) call.tokenRow = await db('email_verification_tokens').where({ id: eventId }).first();
  if (path.endsWith('send-password-reset')) call.resetRow = await db('password_reset_tokens').where({ id: eventId }).first();
  const { status, delayMs } = behaviour(call);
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
