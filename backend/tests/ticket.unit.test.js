import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createHmac, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { authTestDatabase, bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import {
  TicketServiceError,
  assertBookingAllowsCheckin,
  createCancellationIntent,
  issueTicketsForConfirmedBooking,
  verifyTicketQrToken,
  rotateTicketQrForAuthorizedBooking,
} from '../src/modules/ticket/ticket.service.js';
import {
  CheckinError,
  checkInTicket,
  listCheckinShowtimes,
  listAttendees,
} from '../src/modules/ticket/ticket.checkin.service.js';
import {
  TicketLookupError,
  createTicketLookupService,
} from '../src/modules/ticket/ticket.lookup.service.js';
import {
  createTicketQrCredential,
  createTicketManualCredential,
} from '../src/modules/ticket/ticket.crypto.js';

const TEST_LOOKUP_SECRET = 'test-only-ticket-lookup-secret-32-chars-minimum-12345';

function makeQuery(handler) {
  const state = { filters: [], whereIn: [], updates: null, inserts: null, inc: null };
  const chain = {
    join: () => chain,
    leftJoin: () => chain,
    where(a, b) {
      state.filters.push([a, b]);
      return chain;
    },
    andWhere(a, b) {
      if (typeof a === 'function') a.call(chain);
      else state.filters.push([a, b]);
      return chain;
    },
    whereRaw() { return chain; },
    orWhereRaw() { return chain; },
    whereIn(col, vals) {
      state.whereIn.push([col, vals]);
      return chain;
    },
    forUpdate: () => chain,
    forShare: () => chain,
    orderBy: () => chain,
    offset: () => chain,
    limit: () => chain,
    clone: () => chain,
    count: () => ({ first: async () => handler('count', state) }),
    select: (cols) => {
      const p = Promise.resolve(handler('select', { ...state, cols }));
      p.orderBy = () => p;
      p.offset = () => p;
      p.limit = () => p;
      return p;
    },
    first: async (cols) => handler('first', { ...state, cols }),
    pluck: async (col) => handler('pluck', { ...state, col }),
    insert: (row) => {
      state.inserts = row;
      const p = Promise.resolve(handler('insert', state));
      p.returning = async (cols) => handler('insertReturning', { ...state, cols });
      return p;
    },
    update: (patch) => {
      state.updates = patch;
      const p = Promise.resolve(handler('update', state));
      p.returning = async (cols) => handler('updateReturning', { ...state, cols });
      return p;
    },
    increment: async (col, by) => handler('increment', { ...state, inc: [col, by] }),
    del: async () => handler('del', state),
  };
  return chain;
}

describe('ticket.service pure unit tests', () => {
  it('blocks check-in when an active cancellation intent exists and passes when none exists', async () => {
    const bookingId = randomUUID();
    await expect(assertBookingAllowsCheckin(() => makeQuery(() => null), 'bad-uuid'))
      .rejects.toMatchObject({ code: 'INVALID_BOOKING_ID' });

    const blockingTrx = () => makeQuery(() => ({ id: randomUUID(), status: 'refund_pending' }));
    await expect(assertBookingAllowsCheckin(blockingTrx, bookingId))
      .rejects.toMatchObject({ name: 'TicketServiceError', code: 'CANCELLATION_IN_PROGRESS' });

    const clearTrx = () => makeQuery(() => null);
    await expect(assertBookingAllowsCheckin(clearTrx, bookingId)).resolves.toBeUndefined();
  });

  it('issues tickets idempotently for confirmed bookings and rejects invalid/mismatched bookings', async () => {
    const bookingId = randomUUID();
    const showtimeId = randomUUID();
    const bs1 = randomUUID();
    const bs2 = randomUUID();
    const existingTicketId = randomUUID();
    const insertedTickets = [];

    const trx = (table) => makeQuery((op, state) => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed', showtime_id: showtimeId };
      if (table.startsWith('booking_seats')) {
        return [
          { bookingSeatId: bs1, showtimeId },
          { bookingSeatId: bs2, showtimeId },
        ];
      }
      if (table === 'tickets' && op === 'select') {
        return [{ id: existingTicketId, booking_id: bookingId, booking_seat_id: bs1, status: 'valid' }];
      }
      if (table === 'tickets' && op === 'insertReturning') {
        const id = randomUUID();
        insertedTickets.push({ id, ...state.inserts });
        return [{ id, status: 'valid' }];
      }
      return null;
    });

    const issued = await issueTicketsForConfirmedBooking(trx, bookingId);
    expect(issued.createdCount).toBe(1);
    expect(issued.alreadyIssuedCount).toBe(1);
    expect(issued.tickets[0]).toMatchObject({ ticketId: existingTicketId, qrCode: null, manualCode: null, newlyIssued: false });
    expect(issued.tickets[1].newlyIssued).toBe(true);
    expect(issued.tickets[1].qrCode).toMatch(/^ctk_v1_/);
    expect(issued.tickets[1].manualCode).toMatch(/^ctm_v1_/);
    expect(insertedTickets).toHaveLength(1);

    // Rejects unconfirmed booking
    const pendingTrx = () => makeQuery(() => ({ id: bookingId, status: 'pending', showtime_id: showtimeId }));
    await expect(issueTicketsForConfirmedBooking(pendingTrx, bookingId))
      .rejects.toMatchObject({ code: 'BOOKING_NOT_CONFIRMED' });

    // Rejects booking with empty seats
    const emptySeatsTrx = (table) => makeQuery(() => (table === 'bookings' ? { id: bookingId, status: 'confirmed', showtime_id: showtimeId } : []));
    await expect(issueTicketsForConfirmedBooking(emptySeatsTrx, bookingId))
      .rejects.toMatchObject({ code: 'BOOKING_SEATS_EMPTY' });

    // Rejects cross-showtime seat mismatch
    const mismatchTrx = (table) => makeQuery(() => (table === 'bookings'
      ? { id: bookingId, status: 'confirmed', showtime_id: showtimeId }
      : [{ bookingSeatId: bs1, showtimeId: randomUUID() }]));
    await expect(issueTicketsForConfirmedBooking(mismatchTrx, bookingId))
      .rejects.toMatchObject({ code: 'BOOKING_SEAT_SHOWTIME_MISMATCH' });
  });

  it('verifies QR tokens cleanly across malformed, missing, used, and valid states', async () => {
    const cred = createTicketQrCredential();
    expect(await verifyTicketQrToken(() => makeQuery(() => null), 'invalid')).toEqual({ valid: false, reason: 'INVALID_QR' });
    expect(await verifyTicketQrToken(() => makeQuery(() => null), cred.qrCode)).toEqual({ valid: false, reason: 'INVALID_QR' });

    const usedDb = () => makeQuery(() => ({ id: 't1', booking_id: 'b1', booking_seat_id: 'bs1', status: 'used' }));
    expect(await verifyTicketQrToken(usedDb, cred.qrCode)).toEqual({ valid: false, reason: 'TICKET_NOT_VALID', status: 'used' });

    const validDb = () => makeQuery(() => ({ id: 't1', booking_id: 'b1', booking_seat_id: 'bs1', status: 'valid' }));
    expect(await verifyTicketQrToken(validDb, cred.qrCode)).toEqual({
      valid: true, ticketId: 't1', bookingId: 'b1', bookingSeatId: 'bs1', status: 'valid',
    });
  });

  it('rotates QR & manual credentials only for valid tickets of confirmed bookings', async () => {
    const bookingId = randomUUID();
    const ticketId = randomUUID();
    const updates = [];

    const trx = (table) => makeQuery((op, state) => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'tickets' && op === 'first') return { id: ticketId, status: 'valid' };
      if (table === 'tickets' && op === 'update') { updates.push(state.updates); return 1; }
      return null;
    });

    const rotated = await rotateTicketQrForAuthorizedBooking(trx, { ticketId, verifiedBookingId: bookingId });
    expect(rotated.ticketId).toBe(ticketId);
    expect(rotated.qrCode).toMatch(/^ctk_v1_/);
    expect(rotated.manualCode).toMatch(/^ctm_v1_/);
    expect(updates).toHaveLength(1);

    const usedTrx = (table) => makeQuery(() => (table === 'bookings' ? { id: bookingId, status: 'confirmed' } : { id: ticketId, status: 'used' }));
    await expect(rotateTicketQrForAuthorizedBooking(usedTrx, { ticketId, verifiedBookingId: bookingId }))
      .rejects.toMatchObject({ code: 'TICKET_NOT_VALID' });
  });

  it('creates cancellation intents, enforces ticket validity, and reconciles refunded payments', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const refundKey = `refund:${paymentId.toLowerCase()}`;

    // Happy create path
    const createTrx = (table) => makeQuery((op, state) => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents' && op === 'first') return null;
      if (table === 'tickets') return [{ id: randomUUID(), status: 'valid' }];
      if (table === 'payments') return { id: paymentId, status: 'succeeded', refunded_at: null };
      if (table === 'booking_cancellation_intents' && op === 'insertReturning') {
        return [{ id: randomUUID(), ...state.inserts }];
      }
      return null;
    });
    const intent = await createCancellationIntent(createTrx, { bookingId, paymentId });
    expect(intent.status).toBe('refund_pending');
    expect(intent.refund_idempotency_key).toBe(refundKey);

    // Rejects when a ticket is already used
    const usedTicketTrx = (table) => makeQuery(() => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents') return null;
      if (table === 'tickets') return [{ id: randomUUID(), status: 'used' }];
      return null;
    });
    await expect(createCancellationIntent(usedTicketTrx, { bookingId, paymentId }))
      .rejects.toMatchObject({ code: 'TICKET_ALREADY_CHECKED_IN' });

    // Reconciles refunded payment with existing refund_pending intent
    const refundedAt = new Date('2026-12-12T10:00:00Z');
    const existingIntent = { id: randomUUID(), booking_id: bookingId, payment_id: paymentId, refund_idempotency_key: refundKey, status: 'refund_pending' };
    const reconcileTrx = (table) => makeQuery((op) => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents' && op === 'first') return existingIntent;
      if (table === 'tickets') return [{ id: randomUUID(), status: 'valid' }];
      if (table === 'payments') return { id: paymentId, status: 'refunded', refunded_at: refundedAt };
      if (table === 'booking_cancellation_intents' && op === 'updateReturning') {
        return [{ ...existingIntent, status: 'refunded', refunded_at: refundedAt }];
      }
      return null;
    });
    const reconciled = await createCancellationIntent(reconcileTrx, { bookingId, paymentId });
    expect(reconciled.status).toBe('refunded');

    // Rejects payment mismatch on existing intent
    const mismatchTrx = (table) => makeQuery(() => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents') {
        return { ...existingIntent, payment_id: randomUUID() };
      }
      return null;
    });
    await expect(createCancellationIntent(mismatchTrx, { bookingId, paymentId }))
      .rejects.toMatchObject({ code: 'CANCELLATION_PAYMENT_MISMATCH' });

    // Rejects non-refundable payment
    const nonRefTrx = (table) => makeQuery(() => {
      if (table === 'bookings') return { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents') return null;
      if (table === 'tickets') return [{ id: randomUUID(), status: 'valid' }];
      if (table === 'payments') return { id: paymentId, status: 'failed', refunded_at: null };
      return null;
    });
    await expect(createCancellationIntent(nonRefTrx, { bookingId, paymentId }))
      .rejects.toMatchObject({ code: 'PAYMENT_NOT_REFUNDABLE' });
  });
});

describe('ticket.checkin.service pure unit tests', () => {
  const staffId = randomUUID();
  const cinemaId = randomUUID();
  const showtimeId = randomUUID();
  const bookingId = randomUUID();
  const ticketId = randomUUID();
  const actor = { userId: staffId, role: 'staff', cinemaId };

  function makeCheckinDb(overrides = {}) {
    const trx = (table) => makeQuery((op) => {
      if (table === 'users') return overrides.user !== undefined ? overrides.user : { id: staffId, email: 'staff@cinema.local' };
      if (table === 'staff_assignments') return overrides.cinemas ?? [cinemaId];
      if (table === 'tickets' && op === 'first') return overrides.ticket !== undefined ? overrides.ticket : { id: ticketId, booking_id: bookingId, status: 'valid', checked_in_at: null };
      if (table === 'tickets' && op === 'update') return overrides.updateCount ?? 1;
      if (table === 'bookings') return overrides.booking !== undefined ? overrides.booking : { id: bookingId, status: 'confirmed' };
      if (table === 'booking_cancellation_intents') return overrides.intent ?? null;
      if (table === 'ticket_checkins') return [];
      if (table.startsWith('tickets as t') && op === 'first') {
        return overrides.row !== undefined ? overrides.row : {
          cinemaId, showtimeId, movieTitle: 'Dune', roomName: 'Hall 1',
          startsAt: new Date('2026-12-20T12:00:00Z'), showtimeStatus: 'on_sale', rowLabel: 'B', seatNumber: 3,
        };
      }
      if (table.startsWith('tickets as t') && op === 'count') return { total: '1' };
      if (table.startsWith('tickets as t') && op === 'select') return [{ rowLabel: 'B', seatNumber: 3, status: 'valid', checkedInAt: null }];
      if (table.startsWith('showtimes as sh') && op === 'first') return overrides.showtime !== undefined ? overrides.showtime : { cinema_id: cinemaId };
      if (table.startsWith('showtimes as sh') && op === 'count') return { total: '1' };
      if (table.startsWith('showtimes as sh') && op === 'select') {
        return [{ id: showtimeId, cinemaName: 'CGV', roomName: 'Hall 1', movieTitle: 'Dune', startsAt: new Date('2026-12-20T12:00:00Z'), status: 'on_sale' }];
      }
      return null;
    });
    return { transaction: async (fn) => fn(trx) };
  }

  it('checks in a valid manual ticket code inside assigned cinema scope', async () => {
    const manual = createTicketManualCredential();
    const res = await checkInTicket(makeCheckinDb(), actor, { ticketCode: manual.manualCode });
    expect(res).toMatchObject({ ticketId, status: 'used', seatLabel: 'B3', cinemaId, staffEmail: 'staff@cinema.local' });
  });

  it('rejects invalid input (400), forbidden role/scope (403), missing ticket (404), and already-used/cancelling/draft states (409)', async () => {
    const qr = createTicketQrCredential().qrCode;
    await expect(checkInTicket(makeCheckinDb(), actor, {})).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(checkInTicket(makeCheckinDb(), { userId: staffId, role: 'customer' }, { qrCode: qr }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' });
    await expect(checkInTicket(makeCheckinDb({ cinemas: [randomUUID()] }), { userId: staffId, role: 'staff' }, { qrCode: qr }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_CINEMA_SCOPE' });
    await expect(checkInTicket(makeCheckinDb({ ticket: null }), actor, { qrCode: qr }))
      .rejects.toMatchObject({ status: 404, code: 'TICKET_NOT_FOUND' });
    await expect(checkInTicket(makeCheckinDb({ ticket: { id: ticketId, booking_id: bookingId, status: 'used' } }), actor, { qrCode: qr }))
      .rejects.toMatchObject({ status: 409, code: 'TICKET_ALREADY_CHECKED_IN' });
    await expect(checkInTicket(makeCheckinDb({ intent: { id: randomUUID(), status: 'refund_pending' } }), actor, { qrCode: qr }))
      .rejects.toMatchObject({ status: 409, code: 'CANCELLATION_IN_PROGRESS' });
    await expect(checkInTicket(makeCheckinDb({ row: { cinemaId, showtimeId, movieTitle: 'Dune', roomName: 'H1', startsAt: new Date(), showtimeStatus: 'draft', rowLabel: 'A', seatNumber: 1 } }), actor, { qrCode: qr }))
      .rejects.toMatchObject({ status: 409, code: 'SHOWTIME_NOT_ELIGIBLE' });
  });

  it('lists check-in showtimes and attendees scoped to staff cinema without PII', async () => {
    const showtimesRes = await listCheckinShowtimes(makeCheckinDb(), actor, { page: 1, limit: 20 });
    expect(showtimesRes.data).toHaveLength(1);
    expect(showtimesRes.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });

    const attendeesRes = await listAttendees(makeCheckinDb(), actor, showtimeId, { page: 1, limit: 20 });
    expect(attendeesRes.data[0]).toEqual({ seatLabel: 'B3', status: 'valid', checkedInAt: null });
    expect(attendeesRes.data[0]).not.toHaveProperty('guestEmail');

    await expect(listAttendees(makeCheckinDb(), actor, 'not-a-uuid', { page: 1, limit: 20 }))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(listAttendees(makeCheckinDb({ showtime: null }), actor, showtimeId, { page: 1, limit: 20 }))
      .rejects.toMatchObject({ status: 404, code: 'SHOWTIME_NOT_FOUND' });
    await expect(listAttendees(makeCheckinDb({ showtime: { cinema_id: randomUUID() } }), actor, showtimeId, { page: 1, limit: 20 }))
      .rejects.toBeInstanceOf(CheckinError);
  });
});

describe('ticket.lookup.service pure unit tests & Ticket HTTP routes (Supertest)', () => {
  it('enforces config validation, generic anti-enumeration request, OTP verification, and rate limiting', async () => {
    const unconfigured = createTicketLookupService(() => makeQuery(() => null), { secret: 'short', mailer: { configured: false } });
    await expect(unconfigured.request({ referenceCode: 'BK-1', email: 'a@b.com' }))
      .rejects.toMatchObject({ code: 'LOOKUP_UNAVAILABLE', status: 503 });

    const inserted = [];
    const sendOtp = vi.fn().mockResolvedValue(undefined);
    const sendConfirmation = vi.fn().mockResolvedValue(undefined);
    const bookingId = randomUUID();
    const ticketId = randomUUID();
    let attemptCount = 1;

    const makeLookupDb = (challengeOverride = null) => {
      const fn = (table) => makeQuery((op, state) => {
        if (table.startsWith('bookings')) return { id: bookingId, reference_code: 'BK-LOOK-1', status: 'confirmed' };
        if (table === 'tickets' && op === 'first') return { id: ticketId, status: 'valid' };
        if (table.startsWith('tickets as t') && op === 'select') {
          return [{
            ticketId, status: 'valid', rowLabel: 'C', seatNumber: 4,
            movieTitle: 'Dune', cinemaName: 'CGV', roomName: 'Hall 2',
            startsAt: new Date('2026-12-20T12:00:00Z'), referenceCode: 'BK-LOOK-1',
          }];
        }
        if (table === 'tickets' && op === 'update') return 1;
        if (table === 'ticket_lookup_challenges' && op === 'insert') { inserted.push(state.inserts); return []; }
        if (table === 'ticket_lookup_challenges' && op === 'first') return challengeOverride;
        if (table === 'ticket_lookup_challenges' && (op === 'update' || op === 'increment' || op === 'del')) return 1;
        return null;
      });
      fn.raw = async () => ({ rows: [{ attempt_count: attemptCount }] });
      fn.transaction = async (cb) => cb(fn);
      return fn;
    };

    const svc = createTicketLookupService(makeLookupDb(), {
      secret: TEST_LOOKUP_SECRET,
      mailer: { configured: true, sendOtp, sendConfirmation },
      logger: { warn: vi.fn() },
    });
    const reqRes = await svc.request({ referenceCode: 'BK-LOOK-1', email: 'guest@example.com' }, '127.0.0.1');
    expect(reqRes.expiresInSeconds).toBe(600);
    expect(sendOtp).toHaveBeenCalledTimes(1);
    expect(inserted).toHaveLength(1);

    const lookupId = randomUUID();
    const validCode = '123456';
    const validChallenge = {
      id: lookupId,
      booking_id: bookingId,
      delivery_email: 'guest@example.com',
      otp_hash: createHmac('sha256', TEST_LOOKUP_SECRET).update(`${lookupId}:${validCode}`).digest('hex'),
      attempts: 0,
      used_at: null,
      expires_at: new Date(Date.now() + 60_000),
    };
    const svcVerify = createTicketLookupService(makeLookupDb(validChallenge), {
      secret: TEST_LOOKUP_SECRET,
      mailer: { configured: true, sendOtp, sendConfirmation },
      logger: { warn: vi.fn() },
    });
    const verified = await svcVerify.verify({ lookupId, code: validCode }, '127.0.0.1');
    expect(verified.booking.referenceCode).toBe('BK-LOOK-1');
    expect(verified.tickets[0].qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(verified.tickets[0]).not.toHaveProperty('qrCode');
    expect(verified.emailSent).toBe(true);

    // Wrong OTP increments attempts and throws INVALID_OR_EXPIRED_CODE
    await expect(svcVerify.verify({ lookupId, code: '999999' }, '127.0.0.1'))
      .rejects.toMatchObject({ code: 'INVALID_OR_EXPIRED_CODE' });

    // Rate limit exceeded -> 429
    attemptCount = 99;
    await expect(svcVerify.verify({ lookupId, code: validCode }, '127.0.0.1'))
      .rejects.toBeInstanceOf(TicketLookupError);
  });

  it('serves Ticket HTTP endpoints with 410 deprecation, 401/403 RBAC, and no-store headers', async () => {
    const app = createApp({ database: authTestDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;

    const deprecated = await request(app).get('/api/v1/tickets/lookup');
    expect(deprecated.status).toBe(410);
    expect(deprecated.headers['cache-control']).toBe('no-store');
    expect(deprecated.body.error.code).toBe('LOOKUP_VERIFICATION_REQUIRED');

    const unauthCheckin = await request(app).post('/api/v1/tickets/check-in').send({});
    expect(unauthCheckin.status).toBe(401);
    expect(unauthCheckin.headers['cache-control']).toBe('no-store');

    const customerForbidden = await request(app)
      .get('/api/v1/check-in/showtimes')
      .set('Authorization', bearer({ role: 'customer' }));
    expect(customerForbidden.status).toBe(403);

    const badShowtime = await request(app)
      .get(`/api/v1/showtimes/${randomUUID()}/attendees`)
      .set('Authorization', bearer({ role: 'customer' }));
    expect(badShowtime.status).toBe(403);
  });
});
