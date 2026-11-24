import { z } from 'zod';
import { createTicketQrCredential, hashTicketQr } from './ticket.crypto.js';
import { CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES } from './ticket.contract.js';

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

  const payment = await trx('payments')
    .where({ id: paymentId, booking_id: bookingId, status: 'succeeded' })
    .first(['id']);
  if (!payment) {
    throw new TicketServiceError('PAYMENT_NOT_FOUND', 'Payment is not valid for this booking');
  }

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

  const existing = await trx('booking_cancellation_intents')
    .where({ booking_id: bookingId })
    .forUpdate()
    .first(['id', 'status']);
  if (existing) {
    return existing;
  }

  const [intent] = await trx('booking_cancellation_intents')
    .insert({
      booking_id: bookingId,
      payment_id: paymentId,
      refund_idempotency_key: `refund:${paymentId}`,
      status: 'refund_pending',
    })
    .returning(['id', 'booking_id', 'payment_id', 'status']);
  return intent;
}

/**
 * Call inside an EXISTING Knex transaction:
 * await database.transaction(trx => issueTicketsForConfirmedBooking(trx, bookingId));
 *
 * Lock the Booking row first to serialize concurrent issuance for one booking.
 * qrCode is returned ONLY for newly created tickets; existing token plaintext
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
        newlyIssued: false,
      });
      continue;
    }

    const credential = createTicketQrCredential();
    const [ticket] = await trx('tickets').insert({
      booking_id: bookingId,
      booking_seat_id: seat.bookingSeatId,
      qr_token_hash: credential.qrTokenHash,
      status: 'valid',
    }).returning(['id', 'status']);

    createdCount += 1;
    result.push({
      ticketId: ticket.id,
      bookingSeatId: seat.bookingSeatId,
      status: ticket.status,
      qrCode: credential.qrCode,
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
 * Rotate lost QR credentials. verifiedBookingId MUST come from a previously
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

  const credential = createTicketQrCredential();
  await trx('tickets')
    .where({ id: ticketId, booking_id: verifiedBookingId, status: 'valid' })
    .update({ qr_token_hash: credential.qrTokenHash });
  return { ticketId, qrCode: credential.qrCode };
}
