import { z } from 'zod';
import { createTicketQrCredential, createTicketManualCredential, hashTicketQr } from './ticket.crypto.js';
import {
  CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES,
  CANCELLATION_INTENT_STATUS,
} from './ticket.contract.js';

// This module is an internal Core Service API. Do not expose it as a public
// Express endpoint. Role C must authenticate/verify payment confirmation.
export class TicketServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TicketServiceError';
    this.code = code;
  }
}

function assertUuid(value, code) {
  if (!z.uuid().safeParse(value).success) {
    throw new TicketServiceError(code, 'Invalid identifier');
  }
}

const CANCELLATION_INTENT_COLUMNS = [
  'id',
  'booking_id',
  'payment_id',
  'refund_idempotency_key',
  'status',
  'refund_id',
  'refunded_at',
  'created_at',
  'completed_at',
];

async function assertCancellationTicketsAreValid(trx, bookingId) {
  const tickets = await trx('tickets')
    .where({ booking_id: bookingId })
    .forUpdate()
    .orderBy('id', 'asc')
    .select(['id', 'status']);
  if (tickets.length === 0) {
    throw new TicketServiceError('TICKET_NOT_ISSUED', 'No tickets were issued for this booking');
  }
  if (tickets.some((ticket) => ticket.status !== 'valid')) {
    throw new TicketServiceError(
      'TICKET_ALREADY_CHECKED_IN',
      'Cannot cancel a booking with used or cancelled tickets',
    );
  }
}

export async function assertBookingAllowsCheckin(trx, bookingId) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  const intent = await trx('booking_cancellation_intents')
    .where({ booking_id: bookingId })
    .whereIn('status', CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES)
    .forUpdate()
    .first(['id', 'status']);
  if (intent) {
    throw new TicketServiceError(
      'CANCELLATION_IN_PROGRESS',
      'This booking is being cancelled',
    );
  }
}

export async function createCancellationIntent(
  trx,
  { bookingId, paymentId },
) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  assertUuid(paymentId, 'INVALID_PAYMENT_ID');
  const refundKey = `refund:${paymentId.toLowerCase()}`;

  const booking = await trx('bookings')
    .where({ id: bookingId })
    .forUpdate()
    .first(['id', 'status']);
  if (!booking) {
    throw new TicketServiceError('BOOKING_NOT_FOUND', 'Booking does not exist');
  }

  const observedIntent = await trx('booking_cancellation_intents')
    .where({ booking_id: bookingId })
    .first(CANCELLATION_INTENT_COLUMNS);
  if (observedIntent && !observedIntent.payment_id) {
    throw new TicketServiceError(
      'CANCELLATION_RESERVATION_UNAVAILABLE',
      'Cancellation reservation recovery is not available',
    );
  }
  if (
    observedIntent
    && observedIntent.payment_id.toLowerCase() !== paymentId.toLowerCase()
  ) {
    throw new TicketServiceError(
      'CANCELLATION_PAYMENT_MISMATCH',
      'Cancellation intent is already associated with another payment',
    );
  }
  if (
    observedIntent
    && observedIntent.refund_idempotency_key !== refundKey
  ) {
    throw new TicketServiceError(
      'CANCELLATION_IDEMPOTENCY_CONFLICT',
      'Cancellation intent has an inconsistent refund idempotency key',
    );
  }
  if (
    observedIntent
    && [
      CANCELLATION_INTENT_STATUS.FAILED,
      CANCELLATION_INTENT_STATUS.COMPLETED,
    ].includes(observedIntent.status)
  ) {
    return observedIntent;
  }

  if (booking.status !== 'confirmed') {
    throw new TicketServiceError(
      'BOOKING_NOT_CONFIRMED',
      'Booking must be confirmed while cancellation is pending',
    );
  }

  await assertCancellationTicketsAreValid(trx, bookingId);

  const intent = await trx('booking_cancellation_intents')
    .where({ booking_id: bookingId })
    .forUpdate()
    .first(CANCELLATION_INTENT_COLUMNS);
  if (intent && intent.payment_id.toLowerCase() !== paymentId.toLowerCase()) {
    throw new TicketServiceError(
      'CANCELLATION_PAYMENT_MISMATCH',
      'Cancellation intent is already associated with another payment',
    );
  }
  if (intent && intent.refund_idempotency_key !== refundKey) {
    throw new TicketServiceError(
      'CANCELLATION_IDEMPOTENCY_CONFLICT',
      'Cancellation intent has an inconsistent refund idempotency key',
    );
  }
  if (
    intent
    && [
      CANCELLATION_INTENT_STATUS.FAILED,
      CANCELLATION_INTENT_STATUS.COMPLETED,
    ].includes(intent.status)
  ) {
    return intent;
  }

  const payment = await trx('payments')
    .where({ id: paymentId, booking_id: bookingId })
    .forUpdate()
    .first(['id', 'status', 'refunded_at']);
  if (!payment) {
    throw new TicketServiceError('PAYMENT_NOT_FOUND', 'Payment does not belong to this booking');
  }
  if (payment.status === CANCELLATION_INTENT_STATUS.REFUNDED) {
    if (!payment.refunded_at) {
      throw new TicketServiceError(
        'PAYMENT_REFUND_TIMESTAMP_MISSING',
        'A refunded payment must have a refund timestamp',
      );
    }
    if (
      !intent
      || ![
        CANCELLATION_INTENT_STATUS.REFUND_PENDING,
        CANCELLATION_INTENT_STATUS.REFUNDED,
      ].includes(intent.status)
    ) {
      throw new TicketServiceError(
        'CANCELLATION_PAYMENT_STATE_MISMATCH',
        'A refunded payment has no reconcilable cancellation intent',
      );
    }
    const [reconciledIntent] = await trx('booking_cancellation_intents')
      .where({ id: intent.id, booking_id: bookingId, payment_id: paymentId })
      .update({
        status: CANCELLATION_INTENT_STATUS.REFUNDED,
        refunded_at: payment.refunded_at,
      })
      .returning(CANCELLATION_INTENT_COLUMNS);
    if (!reconciledIntent) {
      throw new TicketServiceError(
        'CANCELLATION_INTENT_NOT_FOUND',
        'Cancellation intent disappeared during refund reconciliation',
      );
    }
    return reconciledIntent;
  }
  if (payment.status !== 'succeeded') {
    throw new TicketServiceError(
      'PAYMENT_NOT_REFUNDABLE',
      'Only a succeeded payment can be refunded',
    );
  }
  if (intent) {
    if (intent.status !== CANCELLATION_INTENT_STATUS.REFUND_PENDING) {
      throw new TicketServiceError(
        'CANCELLATION_PAYMENT_STATE_MISMATCH',
        'Cancellation intent and payment states are inconsistent',
      );
    }
    return intent;
  }

  const [createdIntent] = await trx('booking_cancellation_intents')
    .insert({
      booking_id: bookingId,
      payment_id: paymentId,
      refund_idempotency_key: refundKey,
      status: CANCELLATION_INTENT_STATUS.REFUND_PENDING,
    })
    .returning(CANCELLATION_INTENT_COLUMNS);
  return createdIntent;
}

/**
 * Call inside an EXISTING Knex transaction:
 * await database.transaction(trx => issueTicketsForConfirmedBooking(trx, bookingId));
 *
 * Lock the Booking row first to serialize concurrent issuance for one booking.
 * qrCode and manualCode are returned ONLY for newly created tickets; existing token plaintext
 * cannot be recovered from a hash. Never log the response or return it directly
 * through a public API. Deliver credentials securely after transaction commit.
 */
export async function issueTicketsForConfirmedBooking(trx, bookingId) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');

  const booking = await trx('bookings')
    .where({ id: bookingId })
    .forUpdate()
    .first(['id', 'status', 'showtime_id']);

  if (!booking) {
    throw new TicketServiceError('BOOKING_NOT_FOUND', 'Booking does not exist');
  }
  if (booking.status !== 'confirmed') {
    throw new TicketServiceError('BOOKING_NOT_CONFIRMED', 'Booking must be confirmed');
  }

  const seats = await trx('booking_seats as bs')
    .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
    .where('bs.booking_id', bookingId)
    .orderBy('bs.id', 'asc')
    .select('bs.id as bookingSeatId', 'ss.showtime_id as showtimeId');

  if (seats.length === 0) {
    throw new TicketServiceError('BOOKING_SEATS_EMPTY', 'Booking has no seats');
  }
  if (seats.some((seat) => seat.showtimeId !== booking.showtime_id)) {
    throw new TicketServiceError(
      'BOOKING_SEAT_SHOWTIME_MISMATCH',
      'Booking seat belongs to a different showtime',
    );
  }

  const existing = await trx('tickets')
    .whereIn('booking_seat_id', seats.map((seat) => seat.bookingSeatId))
    .select(['id', 'booking_id', 'booking_seat_id', 'status']);
  const existingBySeat = new Map(existing.map((ticket) => [ticket.booking_seat_id, ticket]));

  const result = [];
  let createdCount = 0;
  for (const seat of seats) {
    const oldTicket = existingBySeat.get(seat.bookingSeatId);
    if (oldTicket) {
      if (oldTicket.booking_id !== bookingId) {
        throw new TicketServiceError(
          'TICKET_BOOKING_MISMATCH',
          'Ticket is not associated with this booking',
        );
      }
      // Never regenerate a token on an ordinary retry; no second ticket is issued.
      result.push({
        ticketId: oldTicket.id,
        bookingSeatId: seat.bookingSeatId,
        status: oldTicket.status,
        qrCode: null,
        manualCode: null,
        newlyIssued: false,
      });
      continue;
    }

    const credential = { ...createTicketQrCredential(), ...createTicketManualCredential() };
    const [ticket] = await trx('tickets').insert({
      booking_id: bookingId,
      booking_seat_id: seat.bookingSeatId,
      qr_token_hash: credential.qrTokenHash,
      manual_code_hash: credential.manualCodeHash,
      status: 'valid',
    }).returning(['id', 'status']);

    createdCount += 1;
    result.push({
      ticketId: ticket.id,
      bookingSeatId: seat.bookingSeatId,
      status: ticket.status,
      qrCode: credential.qrCode,
      manualCode: credential.manualCode,
      newlyIssued: true,
    });
  }
  return {
    bookingId,
    createdCount,
    alreadyIssuedCount: result.length - createdCount,
    tickets: result,
  };
}

/**
 * Internal verification primitive for the trusted check-in module (D-07).
 * Do not expose ticket status/IDs from this function to unauthenticated users.
 */
export async function verifyTicketQrToken(database, qrCode) {
  const hash = hashTicketQr(qrCode);
  if (!hash) return { valid: false, reason: 'INVALID_QR' };
  const ticket = await database('tickets')
    .where({ qr_token_hash: hash })
    .first(['id', 'booking_id', 'booking_seat_id', 'status']);
  if (!ticket) return { valid: false, reason: 'INVALID_QR' };
  if (ticket.status !== 'valid') {
    return { valid: false, reason: 'TICKET_NOT_VALID', status: ticket.status };
  }
  return {
    valid: true,
    ticketId: ticket.id,
    bookingId: ticket.booking_id,
    bookingSeatId: ticket.booking_seat_id,
    status: ticket.status,
  };
}

/**
 * Rotate lost QR and manual credentials atomically. verifiedBookingId MUST come from a previously
 * authenticated/authorized server-side ownership check (not from user input).
 * This function does not itself authenticate the user; public endpoint belongs
 * to D-06 with RBAC/ownership checks and rate limits.
 */
export async function rotateTicketQrForAuthorizedBooking(
  trx,
  { ticketId, verifiedBookingId },
) {
  assertUuid(ticketId, 'INVALID_TICKET_ID');
  assertUuid(verifiedBookingId, 'INVALID_BOOKING_ID');

  // Same lock order as issuance (booking first, then ticket).
  const booking = await trx('bookings')
    .where({ id: verifiedBookingId })
    .forUpdate()
    .first(['id', 'status']);
  if (!booking || booking.status !== 'confirmed') {
    throw new TicketServiceError('BOOKING_NOT_CONFIRMED', 'Booking is not confirmed');
  }
  const ticket = await trx('tickets')
    .where({ id: ticketId, booking_id: verifiedBookingId })
    .forUpdate()
    .first(['id', 'status']);
  if (!ticket) {
    throw new TicketServiceError('TICKET_NOT_FOUND', 'Ticket not found for this booking');
  }
  if (ticket.status !== 'valid') {
    throw new TicketServiceError('TICKET_NOT_VALID', 'Cannot rotate a used or cancelled ticket');
  }

  const credential = { ...createTicketQrCredential(), ...createTicketManualCredential() };
  await trx('tickets')
    .where({ id: ticketId, booking_id: verifiedBookingId, status: 'valid' })
    .update({ qr_token_hash: credential.qrTokenHash, manual_code_hash: credential.manualCodeHash });
  return { ticketId, qrCode: credential.qrCode, manualCode: credential.manualCode };
}
