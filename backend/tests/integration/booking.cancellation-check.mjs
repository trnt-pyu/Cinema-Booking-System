import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import {
  createCancellationProcessor,
  reconcilePendingCancellations,
} from '../../src/modules/booking/booking.cancellation.service.js';
import { PaymentRefundError } from '../../src/modules/booking/payment-refund.client.js';
import { checkInTicket } from '../../src/modules/ticket/ticket.checkin.service.js';
import { assertBookingAllowsCheckin } from '../../src/modules/ticket/ticket.service.js';
import { BookingError } from '../../src/modules/booking/booking.service.js';
import { assertDatabase, cleanupFixtures, makeFixtures } from '../../scripts/d07-fixtures.mjs';

const connection = process.env.TEST_DATABASE_URL;
if (connection) assertDatabase(connection, ['/cinema_test']);
else throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const lookupSecret = 'c10-integration-lookup-secret-at-least-32-bytes';

async function fixture({ customer = false, checkedIn = false } = {}) {
  const data = await makeFixtures(db);
  const bookingId = data.bookings[1];
  const startsAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  await db('showtimes')
    .where({ id: data.showtimes[1] })
    .update({ starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 100 * 60 * 1000) });
  if (customer) {
    await db('bookings').where({ id: bookingId }).update({
      user_id: data.customer.userId,
      guest_email: null,
    });
  }
  if (checkedIn) {
    await db('tickets').where({ id: data.ticketsB[0].ticketId }).update({
      status: 'used',
      checked_in_at: db.fn.now(),
    });
  }
  const [payment] = await db('payments').insert({
    booking_id: bookingId,
    amount_vnd: 85000,
    status: 'succeeded',
  }).returning('*');
  return { ...data, bookingId, payment };
}

async function cleanup(data) {
  if (!data) return;
  await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).del();
  await db('payment_refunds').where({ payment_id: data.payment.id }).del();
  await db('payments').where({ id: data.payment.id }).del();
  await cleanupFixtures(db, data);
}

function confirmedRefund(data) {
  let calls = 0;
  return {
    client: {
      async refund() {
        calls += 1;
        const refundedAt = new Date();
        await db('payments').where({ id: data.payment.id }).update({
          status: 'refunded',
          refunded_at: refundedAt,
        });
        return {
          status: 'refunded',
          refundId: randomUUID(),
          paymentId: data.payment.id,
          refundedAt: refundedAt.toISOString(),
        };
      },
    },
    calls: () => calls,
  };
}

test('C-10 PostgreSQL cancellation and refund consistency', async (t) => {
  await t.test('Customer cancellation completes once and atomically releases seats', async () => {
    const data = await fixture({ customer: true });
    try {
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client);
      const result = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'customer', userId: data.customer.userId },
      });
      assert.equal(result.httpStatus, 200);
      const retry = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'customer', userId: data.customer.userId },
      });
      assert.equal(retry.httpStatus, 200);
      assert.equal(refund.calls(), 1);
      assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('payments').where({ id: data.payment.id }).first()).status, 'refunded');
      assert.equal((await db('tickets').where({ booking_id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('showtime_seats').where({ showtime_id: data.showtimes[1] }).first()).status, 'available');
      assert.equal((await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status, 'completed');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('foreign Customer, close showtime and checked-in Ticket are rejected', async () => {
    const scenarios = [
      { customer: true, actor: { type: 'customer', userId: randomUUID() }, code: 'INVALID_BOOKING_ACCESS' },
      { customer: true, close: true, actor: null, code: 'CANCELLATION_TOO_CLOSE' },
      { customer: true, checkedIn: true, actor: null, code: 'TICKET_ALREADY_CHECKED_IN' },
    ];
    for (const scenario of scenarios) {
      const data = await fixture(scenario);
      try {
        if (scenario.close) {
          await db('showtimes').where({ id: data.showtimes[1] }).update({
            starts_at: new Date(Date.now() + 60 * 60 * 1000),
          });
        }
        const refund = confirmedRefund(data);
        const cancel = createCancellationProcessor(db, refund.client);
        await assert.rejects(() => cancel({
          bookingId: data.bookingId,
          actor: scenario.actor || { type: 'customer', userId: data.customer.userId },
        }), (error) => error instanceof BookingError && error.code === scenario.code);
        assert.equal(refund.calls(), 0);
        assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'confirmed');
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('Guest OTP failure is durable and valid OTP consumes the challenge', async () => {
    const data = await fixture();
    const lookupId = randomUUID();
    const code = '123456';
    try {
      await db('ticket_lookup_challenges').insert({
        id: lookupId,
        booking_id: data.bookingId,
        delivery_email: 'd07-guest@example.test',
        otp_hash: createHmac('sha256', lookupSecret).update(`${lookupId}:${code}`).digest('hex'),
        expires_at: new Date(Date.now() + 10 * 60 * 1000),
      });
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client, { lookupSecret });
      await assert.rejects(() => cancel({
        bookingId: data.bookingId,
        actor: { type: 'guest' },
        guestAccess: { lookupId, code: '654321' },
        requestIp: '192.0.2.20',
      }), (error) => error instanceof BookingError && error.code === 'INVALID_OR_EXPIRED_CODE');
      assert.equal((await db('ticket_lookup_challenges').where({ id: lookupId }).first()).attempts, 1);
      const result = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'guest' },
        guestAccess: { lookupId, code },
        requestIp: '192.0.2.20',
      });
      assert.equal(result.httpStatus, 200);
      const challenge = await db('ticket_lookup_challenges').where({ id: lookupId }).first();
      assert.ok(challenge.used_at);
      assert.ok(challenge.cancellation_intent_id);
    } finally {
      await db('ticket_lookup_challenges').where({ id: lookupId }).del();
      await cleanup(data);
    }
  });

  await t.test('unknown and definitive refund outcomes preserve valid states', async () => {
    for (const definitive of [false, true]) {
      const data = await fixture({ customer: true });
      try {
        const client = definitive
          ? { refund: async () => { throw new PaymentRefundError('REFUND_FAILED', 'failed', { status: 422, definitive: true }); } }
          : { refund: async () => { throw new Error('lost response'); } };
        const cancel = createCancellationProcessor(db, client);
        if (definitive) {
          await assert.rejects(() => cancel({
            bookingId: data.bookingId,
            actor: { type: 'customer', userId: data.customer.userId },
          }), (error) => error instanceof BookingError && error.code === 'REFUND_FAILED');
          const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
          assert.equal(intent.status, 'failed');
          await assert.doesNotReject(
            () => db.transaction((trx) => assertBookingAllowsCheckin(trx, data.bookingId)),
          );
        } else {
          const result = await cancel({
            bookingId: data.bookingId,
            actor: { type: 'customer', userId: data.customer.userId },
          });
          assert.equal(result.httpStatus, 202);
          assert.equal((await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status, 'refund_pending');
          assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'confirmed');
          await db('booking_cancellation_intents')
            .where({ booking_id: data.bookingId })
            .update({ refund_reconcile_after: new Date(Date.now() - 1000) });
          await reconcilePendingCancellations(db, confirmedRefund(data).client, null);
          assert.equal(
            (await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status,
            'completed',
          );
        }
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('cancellation and Staff check-in serialize to one winner', async () => {
    const data = await fixture({ customer: true });
    try {
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client);
      const results = await Promise.allSettled([
        cancel({
          bookingId: data.bookingId,
          actor: { type: 'customer', userId: data.customer.userId },
        }),
        checkInTicket(db, {
          userId: data.staffB.userId,
          role: data.staffB.role,
          cinemaId: data.staffB.cinemaId,
        }, { ticketCode: data.ticketsB[0].manualCode }),
      ]);
      const ticket = await db('tickets').where({ id: data.ticketsB[0].ticketId }).first();
      const booking = await db('bookings').where({ id: data.bookingId }).first();
      assert.equal(
        Number(booking.status === 'cancelled') + Number(ticket.status === 'used'),
        1,
      );
      assert.ok(results.some((result) => result.status === 'fulfilled'));
    } finally {
      await cleanup(data);
    }
  });

  await db.destroy();
});
