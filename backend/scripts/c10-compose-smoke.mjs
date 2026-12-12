// Disposable Compose QA only. Do not print fixture data, tokens, mail bodies or provider errors.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
const paymentOwned = process.env.C10_PAYMENT_OWNERSHIP_ENABLED === 'true';
const fixtures = [];
let stage = 'fixture';
async function fixture(refundStatus, confirmationCompleted = true) {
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
  if (paymentOwned && confirmationCompleted) {
    await db('payment_confirmation_outbox').insert({
      payment_id: data.payment.id,
      event_id: randomUUID(),
      payload: { bookingId: data.bookingId, paymentId: data.payment.id, status: 'succeeded' },
      status: 'completed',
    });
  }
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
  const pending = await fixture(paymentOwned ? null : 'pending', false);
  const failed = await fixture('failed');
  stage = 'cancellation outcomes';
  const first = await cancel(success);
  assert.equal(first.status, 200);
  const firstResult = await first.json();
  const replay = await cancel(success);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).data.refundedAt, firstResult.data.refundedAt);
  assert.equal((await cancel(pending)).status, 202);
  assert.equal((await cancel(failed)).status, paymentOwned ? 202 : 422);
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
  assert.deepEqual(intents.map((intent) => intent.status),
    paymentOwned ? ['completed', 'preparing', 'preparing'] : ['completed', 'refund_pending', 'failed']);
  assert.equal(intents[0].notification_status, 'sent');
  for (const [index, data] of fixtures.entries()) {
    const booking = await db('bookings').where({ id: data.bookingId }).first('status');
    const ticket = await db('tickets').where({ booking_id: data.bookingId }).first('status');
    const seat = await db('booking_seats as bs')
      .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
      .where('bs.booking_id', data.bookingId).first('ss.status');
    assert.equal(booking.status, index === 0 ? 'cancelled' : 'confirmed');
    assert.equal(ticket.status, index === 0 ? 'cancelled' : 'valid');
    assert.equal(seat.status, index === 0 ? 'available' : 'sold');
    const refunds = await db('payment_refunds').where({ payment_id: data.payment.id });
    assert.equal(refunds.length, paymentOwned && index === 1 ? 0 : 1);
    if (refunds.length) assert.equal(refunds[0].status, ['succeeded', 'pending', 'failed'][index]);
    const payment = await db('payments').where({ id: data.payment.id }).first('status');
    assert.equal(payment.status, index === 0 ? 'refunded' : 'succeeded');
    if (paymentOwned) {
      assert.equal(intents[index].payment_owned, true);
      const reservations = await db('payment_cancellation_reservations').where({ booking_id: data.bookingId });
      assert.equal(reservations.length, index === 0 ? 1 : 0);
      if (index === 0) assert.equal(reservations[0].status, 'refunded');
    }
  }
  stage = 'notification quarantine';
  await db('booking_cancellation_intents').where({ id: intents[0].id }).update({
    notification_status: 'unknown',
    notification_transport: 'smtp',
    notification_reconcile_after: db.fn.now(),
  });
  await sleep(5500);
  assert.equal(messagesFor(await mailbox(), success).length, 1);
  const quarantined = await db('booking_cancellation_intents').where({ id: intents[0].id })
    .first('notification_status', 'notification_reconcile_after');
  assert.equal(quarantined.notification_status, 'unknown');
  assert.equal(quarantined.notification_reconcile_after, null);
  console.log(`C10 Compose ${paymentOwned ? 'owned' : 'legacy'} PASS: one email on success; pending, uncertain/failed, replay and quarantined notification send no additional mail`);
} catch {
  console.error(`C10 Compose smoke failed at ${stage}`);
  process.exitCode = 1;
} finally {
  for (const data of fixtures) {
    const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first('id');
    if (intent) await db('payment_internal_event_receipts').where({ event_id: intent.id }).del();
    await db('payment_cancellation_reservations').where({ booking_id: data.bookingId }).del();
    await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).del();
    if (data.payment) {
      await db('payment_refunds').where({ payment_id: data.payment.id }).del();
      await db('payments').where({ id: data.payment.id }).del();
    }
    await cleanupFixtures(db, data);
  }
  await db.destroy();
}
