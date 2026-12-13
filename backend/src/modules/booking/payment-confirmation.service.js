import { z } from 'zod';
import { issueTicketsForConfirmedBooking } from '../ticket/ticket.service.js';
import { confirmedBookingSchema } from '../ticket/ticket.contract.js';

const uuidSchema = z.uuid();

export class PaymentConfirmationError extends Error {
  constructor(code, message, status = 409, details = null) {
    super(message);
    this.name = 'PaymentConfirmationError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function getDuplicatePaymentResult(database, {
  bookingId,
  paymentStatus,
}) {
  const booking = await database('bookings')
    .where({ id: bookingId })
    .first(['id', 'status', 'showtime_id', 'reference_code']);
  const expectedBookingStates = paymentStatus === 'succeeded'
    ? ['confirmed']
    : ['cancelled', 'expired'];
  const expectedStatus = paymentStatus === 'succeeded' ? 'confirmed' : 'cancelled';
  if (!booking || !expectedBookingStates.includes(booking.status)) {
    throw new PaymentConfirmationError(
      'PAYMENT_CALLBACK_STATE_CONFLICT',
      'Booking no longer matches the acknowledged Payment event.',
    );
  }
  if (expectedStatus === 'cancelled') {
    return {
      bookingId,
      status: expectedStatus,
      ticketsIssued: 0,
      duplicate: true,
    };
  }

  const tickets = await database('tickets')
    .where({ booking_id: bookingId })
    .orderBy('booking_seat_id', 'asc')
    .select(['booking_seat_id']);
  if (tickets.length === 0) {
    throw new PaymentConfirmationError(
      'PAYMENT_CALLBACK_STATE_CONFLICT',
      'Confirmed Booking is missing its acknowledged Tickets.',
    );
  }
  return {
    bookingId,
    status: expectedStatus,
    ticketsIssued: tickets.length,
    confirmedBooking: confirmedBookingSchema.parse({
      bookingId: booking.id,
      referenceCode: booking.reference_code,
      status: 'confirmed',
      showtimeId: booking.showtime_id,
      bookingSeatIds: tickets.map((ticket) => ticket.booking_seat_id),
    }),
    duplicate: true,
  };
}

function assertUuid(value, code) {
  if (!uuidSchema.safeParse(value).success) {
    throw new PaymentConfirmationError(code, 'Invalid identifier', 400);
  }
}

function validatePaymentResult(booking, result) {
  if (Number(booking.total_amount_vnd) !== result.amountVnd) {
    throw new PaymentConfirmationError(
      'PAYMENT_AMOUNT_MISMATCH',
      'Payment amount does not match the booking total',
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
    (result.status === 'succeeded' && (
      !result.paidAt || Number.isNaN(new Date(result.paidAt).getTime())
    ))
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

  validatePaymentResult(booking, result);

  if (['cancelled', 'expired'].includes(booking.status) && result.status === 'failed') {
    return { bookingId: booking.id, status: 'cancelled', ticketsIssued: 0, tickets: [] };
  }
  if (booking.status !== 'pending') {
    throw new PaymentConfirmationError(
      'BOOKING_NOT_PENDING',
      'Only a pending booking can receive a new payment result',
      409,
      { bookingStatus: booking.status },
    );
  }

  const { showtimeSeats } = await lockBookingSeats(trx, booking.id, booking.showtime_id);
  if (result.status === 'failed') {
    await trx('bookings')
      .where({ id: booking.id, status: 'pending' })
      .update({ status: 'cancelled', updated_at: trx.fn.now() });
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
    .update({ status: 'confirmed', updated_at: trx.fn.now() })
    .returning('id');
  if (!confirmed) {
    throw new PaymentConfirmationError(
      'BOOKING_NOT_PENDING',
      'Booking is no longer pending',
      409,
    );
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

export async function getPaymentEligibility(trx, {
  bookingId,
  actor,
  operation,
  simulateOutcome = null,
}) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  if (!['process', 'access'].includes(operation)) {
    throw new PaymentConfirmationError('INVALID_PAYMENT_OPERATION', 'Invalid payment operation', 400);
  }
  if (operation === 'process' && !['succeeded', 'failed'].includes(simulateOutcome)) {
    throw new PaymentConfirmationError('INVALID_PAYMENT_STATUS', 'Invalid simulator outcome', 400);
  }
  let bookingQuery = trx('bookings').where({ id: bookingId });
  if (operation === 'process') bookingQuery = bookingQuery.forUpdate();
  const booking = await bookingQuery
    .first(['id', 'user_id', 'status', 'total_amount_vnd', 'showtime_id']);
  if (!booking) {
    throw new PaymentConfirmationError('BOOKING_NOT_FOUND', 'Booking does not exist', 404);
  }
  if (actor?.type === 'customer') {
    const user = await trx('users')
      .where({ id: actor.userId })
      .first(['role', 'email_verified', 'authorization_version']);
    if (
      !user
      || user.role !== 'customer'
      || user.email_verified === false
      || Number(user.authorization_version ?? 0) !== actor.authVersion
    ) {
      throw new PaymentConfirmationError(
        'UNAUTHORIZED',
        'Customer authorization is no longer valid',
        401,
      );
    }
  }
  const ownsBooking = actor?.type === 'customer'
    ? booking.user_id?.toLowerCase() === actor.userId?.toLowerCase()
    : actor?.type === 'guest'
      && booking.user_id === null
      && booking.id.toLowerCase() === actor.bookingId?.toLowerCase();
  if (!ownsBooking) {
    // #158: not-owned and missing are the same 404, so booking ids cannot be probed.
    throw new PaymentConfirmationError('BOOKING_NOT_FOUND', 'Booking does not exist', 404);
  }
  if (operation === 'process' && booking.status !== 'pending') {
    throw new PaymentConfirmationError('BOOKING_NOT_PENDING', 'Booking is no longer pending');
  }
  if (operation === 'process' && simulateOutcome === 'succeeded') {
    const { showtimeSeats } = await lockBookingSeats(trx, booking.id, booking.showtime_id);
    const databaseTime = await trx.raw('SELECT clock_timestamp() AS now');
    assertSeatsHeldByBooking(
      showtimeSeats,
      booking.id,
      new Date(databaseTime.rows[0].now).getTime(),
    );
  }
  return {
    bookingId: booking.id,
    status: booking.status,
    amountVnd: Number(booking.total_amount_vnd),
  };
}
