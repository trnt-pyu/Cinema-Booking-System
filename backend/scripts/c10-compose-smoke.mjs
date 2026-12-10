// Disposable Compose QA only. Do not print fixture data, tokens, mail bodies or provider errors.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import knex from 'knex';
import { makeFixtures, cleanupFixtures } from './d07-fixtures.mjs';
import { signTestToken } from '../tests/helpers/auth-token.js';

const url = new URL(process.env.DATABASE_URL || 'http://invalid');
if (process.env.C10_QA_ONLY !== '1' || process.env.NODE_ENV !== 'development'
  || url.hostname !== 'db' || url.pathname !== '/cinema_dev') {
  throw new Error('Isolated C10 Compose QA only');
}
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL, pool: { min: 0, max: 3 } });
const fixtures = [];
let stage = 'fixture';
async function fixture(refundStatus) {
  const data = await makeFixtures(db);
  fixtures.push(data);
  data.bookingId = data.bookings[1];
  const startsAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  await db('showtimes').where({ id: data.showtimes[1] })
    .update({ starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 6000000) });
  await db('bookings').where({ id: data.bookingId })
    .update({ user_id: data.customer.userId, guest_email: null });
  [data.payment] = await db('payments').insert({
    booking_id: data.bookingId, amount_vnd: 85000, status: 'succeeded',
  }).returning('*');
  if (refundStatus) {
    await db('payment_refunds').insert({
      payment_id: data.payment.id,
      refund_idempotency_key: `refund:${data.payment.id}`,
      status: refundStatus,
    });
  }
  return data;
}
async function cancel(data) {
  const token = signTestToken(
    { role: 'customer', userId: data.customer.userId },
    { secret: process.env.AUTH_JWT_SECRET },
  );
  return fetch(`http://127.0.0.1:3000/api/v1/bookings/${data.bookingId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(15000),
  });
}
async function mailbox() {
  const response = await fetch('http://mailpit:8025/api/v1/messages', { signal: AbortSignal.timeout(5000) });
  assert.ok(response.ok, 'Mailpit is available');
  return (await response.json()).messages ?? [];
}
function messagesFor(messages, data) {
  return messages.filter((row) => row.To?.some((recipient) => recipient.Address === data.customer.email)
    && row.Subject.startsWith('Xác nhận hủy vé'));
}

try {
  const success = await fixture();
  const pending = await fixture('pending');
  const failed = await fixture('failed');
  stage = 'cancellation outcomes';
  assert.equal((await cancel(success)).status, 200);
  assert.equal((await cancel(success)).status, 200);
  assert.equal((await cancel(pending)).status, 202);
  assert.equal((await cancel(failed)).status, 422);
  stage = 'mailbox';
  let messages;
  for (let i = 0; i < 40; i += 1) {
    messages = await mailbox();
    if (messagesFor(messages, success).length) break;
    await sleep(250);
  }
  assert.equal(messagesFor(messages, success).length, 1);
  await sleep(5500);
  messages = await mailbox();
  assert.equal(messagesFor(messages, success).length, 1);
  assert.equal(messagesFor(messages, pending).length, 0);
  assert.equal(messagesFor(messages, failed).length, 0);
  const intents = await Promise.all(fixtures.map((data) => db('booking_cancellation_intents')
    .where({ booking_id: data.bookingId }).first()));
  assert.deepEqual(intents.map((intent) => intent.status), ['completed', 'refund_pending', 'failed']);
  assert.equal(intents[0].notification_status, 'sent');
  console.log('C10 Compose PASS: successful refund sends one cancellation email; pending, failed and replay send no additional mail');
} catch {
  console.error(`C10 Compose smoke failed at ${stage}`);
  process.exitCode = 1;
} finally {
  for (const data of fixtures) {
    await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).del();
    if (data.payment) {
      await db('payment_refunds').where({ payment_id: data.payment.id }).del();
      await db('payments').where({ id: data.payment.id }).del();
    }
    await cleanupFixtures(db, data);
  }
  await db.destroy();
}
