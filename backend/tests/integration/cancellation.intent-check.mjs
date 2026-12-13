import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import {
  assertBookingAllowsCheckin,
  createCancellationIntent,
  TicketServiceError,
  rotateTicketQrForAuthorizedBooking,
} from '../../src/modules/ticket/ticket.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

test('C-02: cancellation intent helper distinguishes blocking and terminal states', async (t) => {
  const db = knex({ client: 'pg', connection, pool: { min: 1, max: 4 } });
  t.after(async () => db.destroy());

  await db.transaction(async (trx) => {
    await trx.raw('SAVEPOINT c02_assertion');
    try {
      const [cinema] = await trx('cinemas').insert({
        name: `C02 ${randomUUID()}`,
        address: 'Synthetic QA',
      }).returning(['id']);
      const [room] = await trx('rooms').insert({
        cinema_id: cinema.id,
        name: 'C02 room',
      }).returning(['id']);
      const [seat] = await trx('seats').insert({
        room_id: room.id,
        row_label: 'A',
        seat_number: 1,
      }).returning(['id']);
      const [movie] = await trx('movies').insert({
        title: 'C02 test',
        duration_minutes: 100,
      }).returning(['id']);
      const [showtime] = await trx('showtimes').insert({
        movie_id: movie.id,
        room_id: room.id,
        starts_at: new Date(Date.now() + 86400000),
        ends_at: new Date(Date.now() + 90000000),
      }).returning(['id']);
      const [showtimeSeat] = await trx('showtime_seats').insert({
        showtime_id: showtime.id,
        seat_id: seat.id,
        status: 'sold',
      }).returning(['id']);
      const [booking] = await trx('bookings').insert({
        showtime_id: showtime.id,
        reference_code: `C02-${randomUUID()}`,
        status: 'confirmed',
        total_amount_vnd: 85000,
      }).returning(['id']);
      const [bookingSeat] = await trx('booking_seats').insert({
        booking_id: booking.id,
        showtime_seat_id: showtimeSeat.id,
        unit_price_vnd: 85000,
      }).returning(['id']);
      const [ticket] = await trx('tickets').insert({
        booking_id: booking.id,
        booking_seat_id: bookingSeat.id,
        qr_token_hash: randomUUID(),
        status: 'valid',
      }).returning(['id']);
      const [payment] = await trx('payments').insert({
        booking_id: booking.id,
        amount_vnd: 85000,
        status: 'succeeded',
      }).returning(['id']);

      await assert.doesNotReject(
        () => assertBookingAllowsCheckin(trx, booking.id),
      );

      await trx('booking_cancellation_intents').insert({
        booking_id: booking.id,
        status: 'preparing',
      });
      await assert.rejects(
        () => assertBookingAllowsCheckin(trx, booking.id),
        (error) => error instanceof TicketServiceError && error.code === 'CANCELLATION_IN_PROGRESS',
      );
      await assert.rejects(
        () => createCancellationIntent(trx, { bookingId: booking.id, paymentId: payment.id }),
        (error) => error instanceof TicketServiceError && error.code === 'CANCELLATION_RESERVATION_UNAVAILABLE',
      );
      await trx('booking_cancellation_intents').where({ booking_id: booking.id }).del();

      const intent = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
      assert.equal(intent.status, 'refund_pending');
      assert.equal(intent.refund_idempotency_key, `refund:${payment.id}`);
      const retriedIntent = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
      assert.deepEqual(retriedIntent, intent);
      assert.deepEqual(
        Object.keys(retriedIntent).sort(),
        Object.keys(intent).sort(),
      );

      await assert.rejects(
        () => createCancellationIntent(trx, {
          bookingId: booking.id,
          paymentId: randomUUID(),
        }),
        (error) => error instanceof TicketServiceError
          && error.code === 'CANCELLATION_PAYMENT_MISMATCH',
      );

      await assert.rejects(
        () => assertBookingAllowsCheckin(trx, booking.id),
        (error) => error instanceof TicketServiceError
          && error.code === 'CANCELLATION_IN_PROGRESS',
      );

      const refundedAt = new Date();
      await trx('payments')
        .where({ id: payment.id })
        .update({ status: 'refunded' });
      await assert.rejects(
        () => createCancellationIntent(trx, {
          bookingId: booking.id,
          paymentId: payment.id,
        }),
        (error) => error instanceof TicketServiceError
          && error.code === 'PAYMENT_REFUND_TIMESTAMP_MISSING',
      );
      await trx('payments')
        .where({ id: payment.id })
        .update({ refunded_at: refundedAt });
      const reconciledIntent = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
      assert.equal(reconciledIntent.status, 'refunded');
      assert.equal(reconciledIntent.refunded_at.toISOString(), refundedAt.toISOString());
      const reconciledRetry = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
      assert.deepEqual(reconciledRetry, reconciledIntent);
      assert.deepEqual(
        Object.keys(reconciledIntent).sort(),
        Object.keys(intent).sort(),
      );
      await assert.rejects(
        () => assertBookingAllowsCheckin(trx, booking.id),
        (error) => error instanceof TicketServiceError
          && error.code === 'CANCELLATION_IN_PROGRESS',
      );

      await trx('payments')
        .where({ id: payment.id })
        .update({ status: 'succeeded', refunded_at: null });
      await trx('booking_cancellation_intents')
        .where({ booking_id: booking.id })
        .update({ status: 'failed' });
      await assert.doesNotReject(
        () => assertBookingAllowsCheckin(trx, booking.id),
      );
      const failedIntentRetry = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
      assert.equal(failedIntentRetry.status, 'failed');
      assert.equal(failedIntentRetry.id, intent.id);

      const completedAt = new Date();
      await trx('payments')
        .where({ id: payment.id })
        .update({ status: 'refunded', refunded_at: refundedAt });
      await trx('bookings')
        .where({ id: booking.id })
        .update({ status: 'cancelled' });
      await trx('tickets')
        .where({ id: ticket.id })
        .update({ status: 'cancelled' });
      await trx('showtime_seats')
        .where({ id: showtimeSeat.id })
        .update({ status: 'available' });
      await trx('booking_cancellation_intents')
        .where({ booking_id: booking.id })
        .update({
          status: 'completed',
          refunded_at: refundedAt,
          completed_at: completedAt,
        });
      await assert.doesNotReject(
        () => assertBookingAllowsCheckin(trx, booking.id),
      );

      await trx('payments')
        .where({ id: payment.id })
        .update({ status: 'succeeded', refunded_at: null });
      await trx('bookings')
        .where({ id: booking.id })
        .update({ status: 'confirmed' });
      await trx('tickets')
        .where({ id: ticket.id })
        .update({ status: 'valid' });
      await trx('showtime_seats')
        .where({ id: showtimeSeat.id })
        .update({ status: 'sold' });
      await trx('booking_cancellation_intents')
        .where({ booking_id: booking.id })
        .update({
          status: 'refund_pending',
          refunded_at: null,
          completed_at: null,
        });
      await assert.doesNotReject(
        () => rotateTicketQrForAuthorizedBooking(trx, {
          ticketId: ticket.id,
          verifiedBookingId: booking.id,
        }),
      );

      await trx('tickets').where({ id: ticket.id }).update({ status: 'used' });
      await assert.rejects(
        () => createCancellationIntent(trx, {
          bookingId: booking.id,
          paymentId: payment.id,
        }),
        (error) => error instanceof TicketServiceError
          && error.code === 'TICKET_ALREADY_CHECKED_IN',
      );
    } finally {
      await trx.raw('ROLLBACK TO SAVEPOINT c02_assertion');
      await trx.raw('RELEASE SAVEPOINT c02_assertion');
    }
  });
});
