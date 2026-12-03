import { z } from 'zod';
import { issueTicketsForConfirmedBooking } from '../ticket/ticket.service.js';
import { confirmedBookingSchema } from '../ticket/ticket.contract.js';

const uuidSchema = z.uuid();

export class PaymentConfirmationError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'PaymentConfirmationError';
    this.code = code;
    this.status = status;
  }
}

function assertUuid(value, code) {
  if (!uuidSchema.safeParse(value).success) {
    throw new PaymentConfirmationError(code, 'Invalid identifier', 400);
  }
}

function toMillis(value) {
  if (!value) return null;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

function validatePaymentResult(payment, booking, result) {
  if (!payment || payment.booking_id !== booking.id) {
    throw new PaymentConfirmationError('PAYMENT_NOT_FOUND', 'Payment does not belong to this booking', 404);
  }
  if (Number(payment.amount_vnd) !== result.amountVnd
    || Number(booking.total_amount_vnd) !== result.amountVnd) {
    throw new PaymentConfirmationError(
      'PAYMENT_AMOUNT_MISMATCH',
      'Payment amount does not match the booking total',
    );
  }
  if (payment.status !== result.status) {
    throw new PaymentConfirmationError(
      'PAYMENT_STATUS_MISMATCH',
      'Payment result does not match the recorded payment status',
    );
  }
  if (payment.provider_reference !== result.providerReference) {
    throw new PaymentConfirmationError(
      'PAYMENT_REFERENCE_MISMATCH',
      'Payment provider reference does not match',
    );
  }
  if (result.status === 'succeeded') {
    if (
      toMillis(payment.paid_at) === null
      || toMillis(payment.paid_at) !== toMillis(result.paidAt)
    ) {
      throw new PaymentConfirmationError(
        'PAYMENT_TIMESTAMP_MISMATCH',
        'Payment confirmation timestamp does not match',
      );
    }
  } else if (payment.paid_at || result.paidAt !== null) {
    throw new PaymentConfirmationError(
      'PAYMENT_TIMESTAMP_MISMATCH',
      'A failed payment cannot have a paid timestamp',
    );
  }
}

async function lockBookingSeats(trx, bookingId, showtimeId) {
  const bookingSeats = await trx('booking_seats')
    .where({ booking_id: bookingId })
    .orderBy('showtime_seat_id', 'asc')
    .select(['id', 'showtime_seat_id']);
  if (bookingSeats.length === 0) {
    throw new PaymentConfirmationError('BOOKING_SEATS_EMPTY', 'Booking has no seats');
  }

  const showtimeSeatIds = bookingSeats.map((seat) => seat.showtime_seat_id);
  const showtimeSeats = await trx('showtime_seats')
    .whereIn('id', showtimeSeatIds)
    .orderBy('id', 'asc')
    .forUpdate()
    .select(['id', 'showtime_id', 'status', 'held_by_booking_id', 'hold_expires_at']);
  if (
    showtimeSeats.length !== bookingSeats.length
    || showtimeSeats.some((seat) => seat.showtime_id !== showtimeId)
  ) {
    throw new PaymentConfirmationError('BOOKING_SEAT_SHOWTIME_MISMATCH', 'Booking seats are invalid');
  }
  return { bookingSeats, showtimeSeats };
}

function assertSeatsHeldByBooking(showtimeSeats, bookingId, now) {
  if (showtimeSeats.some((seat) => (
    seat.status !== 'held' || seat.held_by_booking_id !== bookingId
  ))) {
    throw new PaymentConfirmationError('SEAT_HOLD_LOST', 'One or more booking seats are no longer held');
  }
  if (showtimeSeats.some((seat) => (
    !seat.hold_expires_at || new Date(seat.hold_expires_at).getTime() <= now
  ))) {
    throw new PaymentConfirmationError('BOOKING_HOLD_EXPIRED', 'The booking seat hold has expired');
  }
}

function createConfirmationResult(booking, issued) {
  const confirmedBooking = confirmedBookingSchema.parse({
    bookingId: booking.id,
    referenceCode: booking.reference_code,
    status: 'confirmed',
    showtimeId: booking.showtime_id,
    bookingSeatIds: issued.tickets.map((ticket) => ticket.bookingSeatId),
  });
  return {
    bookingId: booking.id,
    status: 'confirmed',
    ticketsIssued: issued.tickets.length,
    tickets: issued.tickets,
    confirmedBooking,
  };
}

/**
 * Apply a trusted Payment Service result within the caller's PostgreSQL
 * transaction. Successful results confirm the booking and issue tickets in
 * that same transaction; failed results cancel the booking and release its
 * remaining holds. The returned QR credentials are for trusted delivery only.
 */
export async function applyPaymentResult(trx, result) {
  if (!result || !['succeeded', 'failed'].includes(result.status)) {
    throw new PaymentConfirmationError('INVALID_PAYMENT_STATUS', 'Invalid payment status', 400);
  }
  if (!Number.isSafeInteger(result.amountVnd) || result.amountVnd < 0) {
    throw new PaymentConfirmationError('INVALID_PAYMENT_AMOUNT', 'Invalid payment amount', 400);
  }
  if (typeof result.providerReference !== 'string' || !result.providerReference) {
    throw new PaymentConfirmationError('INVALID_PAYMENT_REFERENCE', 'Invalid payment reference', 400);
  }
  if (
    (result.status === 'succeeded' && toMillis(result.paidAt) === null)
    || (result.status === 'failed' && result.paidAt !== null)
  ) {
    throw new PaymentConfirmationError('PAYMENT_TIMESTAMP_MISMATCH', 'Invalid payment timestamp', 400);
  }
  assertUuid(result.bookingId, 'INVALID_BOOKING_ID');
  assertUuid(result.paymentId, 'INVALID_PAYMENT_ID');

  const booking = await trx('bookings')
    .where({ id: result.bookingId })
    .forUpdate()
    .first(['id', 'status', 'showtime_id', 'reference_code', 'total_amount_vnd']);
  if (!booking) {
    throw new PaymentConfirmationError('BOOKING_NOT_FOUND', 'Booking does not exist', 404);
  }

  const payment = await trx('payments')
    .where({ id: result.paymentId })
    .forUpdate()
    .first(['id', 'booking_id', 'amount_vnd', 'status', 'provider_reference', 'paid_at']);
  validatePaymentResult(payment, booking, result);

  if (booking.status === 'confirmed' && result.status === 'succeeded') {
    const issued = await issueTicketsForConfirmedBooking(trx, booking.id);
    return createConfirmationResult(booking, issued);
  }
  if (['cancelled', 'expired'].includes(booking.status) && result.status === 'failed') {
    return { bookingId: booking.id, status: 'cancelled', ticketsIssued: 0, tickets: [] };
  }
  if (booking.status !== 'pending') {
    throw new PaymentConfirmationError(
      'BOOKING_NOT_PENDING',
      'Only a pending booking can receive a new payment result',
    );
  }

  const { showtimeSeats } = await lockBookingSeats(trx, booking.id, booking.showtime_id);
  if (result.status === 'failed') {
    await trx('bookings').where({ id: booking.id, status: 'pending' }).update({ status: 'cancelled' });
    await trx('showtime_seats')
      .whereIn('id', showtimeSeats.map((seat) => seat.id))
      .where({ status: 'held', held_by_booking_id: booking.id })
      .update({
        status: 'available',
        held_by_booking_id: null,
        hold_expires_at: null,
      });
    return { bookingId: booking.id, status: 'cancelled', ticketsIssued: 0, tickets: [] };
  }

  const databaseTime = await trx.raw('SELECT clock_timestamp() AS now');
  const now = new Date(databaseTime.rows[0].now).getTime();
  assertSeatsHeldByBooking(showtimeSeats, booking.id, now);

  const [confirmed] = await trx('bookings')
    .where({ id: booking.id, status: 'pending' })
    .update({ status: 'confirmed' })
    .returning('id');
  if (!confirmed) {
    throw new PaymentConfirmationError('BOOKING_NOT_PENDING', 'Booking is no longer pending');
  }

  const soldCount = await trx('showtime_seats')
    .whereIn('id', showtimeSeats.map((seat) => seat.id))
    .where({ status: 'held', held_by_booking_id: booking.id })
    .update({
      status: 'sold',
      held_by_booking_id: null,
      hold_expires_at: null,
    });
  if (Number(soldCount) !== showtimeSeats.length) {
    throw new PaymentConfirmationError('SEAT_HOLD_LOST', 'One or more booking seats are no longer held');
  }

  const issued = await issueTicketsForConfirmedBooking(trx, booking.id);
  return createConfirmationResult(booking, issued);
}
