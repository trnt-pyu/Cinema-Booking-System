import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { authTestDatabase, bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import {
  PaymentConfirmationError,
  getDuplicatePaymentResult,
  applyPaymentResult,
  getPaymentEligibility,
} from '../src/modules/booking/payment-confirmation.service.js';
import { SeatMapService } from '../src/modules/booking/seat-map.service.js';
import {
  createBookingSchema,
  customerBookingHistoryQuerySchema,
  adminBookingListQuerySchema,
  bookingReferenceParamSchema,
  cancelBookingBodySchema,
} from '../src/modules/booking/booking.schema.js';
import { showtimeIdParamSchema } from '../src/modules/booking/seat-map.schema.js';

function makeTrx(handlers) {
  const mk = (table) => {
    const ctx = { filters: [], whereIn: [], updates: null, inserts: null };
    const b = {
      join: () => b,
      where(f) { ctx.filters.push(f); return b; },
      whereIn(c, v) { ctx.whereIn.push([c, v]); return b; },
      orderBy: () => b,
      forUpdate: () => b,
      first: async () => handlers.first?.(table, ctx),
      select: async () => handlers.select?.(table, ctx) ?? [],
      update(patch) {
        ctx.updates = patch;
        const val = handlers.update ? handlers.update(table, ctx) : 1;
        const p = Promise.resolve(val);
        p.returning = async () => handlers.updateReturning?.(table, ctx) ?? [{ id: 'ok' }];
        return p;
      },
      insert(row) {
        ctx.inserts = row;
        const p = Promise.resolve(handlers.insert?.(table, row) ?? []);
        p.returning = async () => handlers.insertReturning?.(table, row) ?? [{ id: randomUUID(), status: 'valid' }];
        return p;
      },
    };
    return b;
  };
  const trx = (table) => mk(table);
  trx.fn = { now: () => new Date('2026-12-12T12:00:00Z') };
  trx.raw = async () => ({ rows: [{ now: new Date('2026-12-12T12:00:00Z') }] });
  return trx;
}

describe('payment-confirmation.service pure unit tests', () => {
  it('returns duplicate confirmed/cancelled payment results and rejects state conflicts', async () => {
    const bookingId = randomUUID();
    const showtimeId = randomUUID();
    const seatId = randomUUID();

    const confirmedDb = makeTrx({
      first: () => ({ id: bookingId, status: 'confirmed', showtime_id: showtimeId, reference_code: 'BK-DUP-1' }),
      select: () => [{ booking_seat_id: seatId }],
    });
    const dupConfirmed = await getDuplicatePaymentResult(confirmedDb, { bookingId, paymentStatus: 'succeeded' });
    expect(dupConfirmed).toMatchObject({ bookingId, status: 'confirmed', ticketsIssued: 1, duplicate: true });
    expect(dupConfirmed.confirmedBooking.bookingSeatIds).toEqual([seatId]);

    const cancelledDb = makeTrx({
      first: () => ({ id: bookingId, status: 'expired', showtime_id: showtimeId, reference_code: 'BK-DUP-2' }),
    });
    expect(await getDuplicatePaymentResult(cancelledDb, { bookingId, paymentStatus: 'failed' }))
      .toEqual({ bookingId, status: 'cancelled', ticketsIssued: 0, duplicate: true });

    const missingTicketsDb = makeTrx({
      first: () => ({ id: bookingId, status: 'confirmed', showtime_id: showtimeId, reference_code: 'BK-DUP-3' }),
      select: () => [],
    });
    await expect(getDuplicatePaymentResult(missingTicketsDb, { bookingId, paymentStatus: 'succeeded' }))
      .rejects.toMatchObject({ code: 'PAYMENT_CALLBACK_STATE_CONFLICT', status: 409 });

    const mismatchDb = makeTrx({
      first: () => ({ id: bookingId, status: 'pending', showtime_id: showtimeId, reference_code: 'BK-DUP-4' }),
    });
    await expect(getDuplicatePaymentResult(mismatchDb, { bookingId, paymentStatus: 'succeeded' }))
      .rejects.toBeInstanceOf(PaymentConfirmationError);
  });

  it('validates applyPaymentResult inputs and rejects missing booking, amount mismatch, and non-pending status', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const emptyTrx = makeTrx({ first: () => null });

    await expect(applyPaymentResult(emptyTrx, { status: 'weird' })).rejects.toMatchObject({ code: 'INVALID_PAYMENT_STATUS', status: 400 });
    await expect(applyPaymentResult(emptyTrx, { status: 'succeeded', amountVnd: -1 })).rejects.toMatchObject({ code: 'INVALID_PAYMENT_AMOUNT', status: 400 });
    await expect(applyPaymentResult(emptyTrx, { status: 'succeeded', amountVnd: 90000, providerReference: '' })).rejects.toMatchObject({ code: 'INVALID_PAYMENT_REFERENCE', status: 400 });
    await expect(applyPaymentResult(emptyTrx, { status: 'failed', amountVnd: 90000, providerReference: 'REF', paidAt: '2026-12-12T12:00:00Z' })).rejects.toMatchObject({ code: 'PAYMENT_TIMESTAMP_MISMATCH', status: 400 });

    await expect(applyPaymentResult(emptyTrx, {
      bookingId, paymentId, status: 'succeeded', amountVnd: 90000, providerReference: 'REF', paidAt: '2026-12-12T12:00:00Z',
    })).rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND', status: 404 });

    const amountMismatchTrx = makeTrx({
      first: () => ({ id: bookingId, status: 'pending', showtime_id: randomUUID(), reference_code: 'BK-1', total_amount_vnd: 120000 }),
    });
    await expect(applyPaymentResult(amountMismatchTrx, {
      bookingId, paymentId, status: 'succeeded', amountVnd: 90000, providerReference: 'REF', paidAt: '2026-12-12T12:00:00Z',
    })).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH', status: 409 });

    const alreadyCancelledTrx = makeTrx({
      first: () => ({ id: bookingId, status: 'cancelled', showtime_id: randomUUID(), reference_code: 'BK-2', total_amount_vnd: 90000 }),
    });
    expect(await applyPaymentResult(alreadyCancelledTrx, {
      bookingId, paymentId, status: 'failed', amountVnd: 90000, providerReference: 'REF', paidAt: null,
    })).toEqual({ bookingId, status: 'cancelled', ticketsIssued: 0, tickets: [] });
  });

  it('applies failed payment by cancelling booking and releasing held seats, and applies succeeded payment by confirming + issuing tickets', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const showtimeId = randomUUID();
    const bookingSeatId = randomUUID();
    const showtimeSeatId = randomUUID();
    const updates = [];
    let bookingStatus = 'pending';

    const makeFlowTrx = (holdExpiresAt) => makeTrx({
      first: (table) => {
        if (table === 'bookings') {
          return { id: bookingId, status: bookingStatus, showtime_id: showtimeId, reference_code: 'BK-OK-1', total_amount_vnd: 90000 };
        }
        return null;
      },
      select: (table) => {
        if (table === 'booking_seats') return [{ id: bookingSeatId, showtime_seat_id: showtimeSeatId }];
        if (table === 'booking_seats as bs') return [{ bookingSeatId, showtimeId }];
        if (table === 'showtime_seats') return [{ id: showtimeSeatId, showtime_id: showtimeId, status: 'held', held_by_booking_id: bookingId, hold_expires_at: holdExpiresAt }];
        if (table === 'tickets') return [];
        return [];
      },
      update: (table, ctx) => {
        updates.push({ table, patch: ctx.updates });
        if (table === 'bookings' && ctx.updates.status) bookingStatus = ctx.updates.status;
        return 1;
      },
      updateReturning: (table, ctx) => {
        updates.push({ table, patch: ctx.updates });
        if (table === 'bookings' && ctx.updates.status) bookingStatus = ctx.updates.status;
        return [{ id: bookingId }];
      },
      insertReturning: () => [{ id: randomUUID(), status: 'valid' }],
    });

    // Failed outcome releases holds
    const failRes = await applyPaymentResult(makeFlowTrx(new Date('2026-12-12T12:10:00Z')), {
      bookingId, paymentId, status: 'failed', amountVnd: 90000, providerReference: 'SIM_FAIL', paidAt: null,
    });
    expect(failRes).toEqual({ bookingId, status: 'cancelled', ticketsIssued: 0, tickets: [] });
    expect(updates.some((u) => u.table === 'showtime_seats' && u.patch.status === 'available')).toBe(true);

    // Expired hold rejects succeeded confirmation
    bookingStatus = 'pending';
    await expect(applyPaymentResult(makeFlowTrx(new Date('2026-12-12T11:59:00Z')), {
      bookingId, paymentId, status: 'succeeded', amountVnd: 90000, providerReference: 'SIM_OK', paidAt: '2026-12-12T12:00:00Z',
    })).rejects.toMatchObject({ code: 'BOOKING_HOLD_EXPIRED', status: 409 });

    // Active hold confirms booking, marks seats sold, and issues tickets
    bookingStatus = 'pending';
    const okRes = await applyPaymentResult(makeFlowTrx(new Date('2026-12-12T12:10:00Z')), {
      bookingId, paymentId, status: 'succeeded', amountVnd: 90000, providerReference: 'SIM_OK', paidAt: '2026-12-12T12:00:00Z',
    });
    expect(okRes.status).toBe('confirmed');
    expect(okRes.ticketsIssued).toBe(1);
    expect(okRes.tickets[0].newlyIssued).toBe(true);
  });

  it('validates getPaymentEligibility ownership, stale customer authVersion, and guest capability', async () => {
    const bookingId = randomUUID();
    const userId = randomUUID();
    const showtimeId = randomUUID();
    const bookingSeatId = randomUUID();
    const showtimeSeatId = randomUUID();

    const customerTrx = makeTrx({
      first: (table) => {
        if (table === 'bookings') return { id: bookingId, user_id: userId, status: 'pending', total_amount_vnd: 90000, showtime_id: showtimeId };
        if (table === 'users') return { role: 'customer', email_verified: true, authorization_version: 2 };
        return null;
      },
      select: (table) => {
        if (table === 'booking_seats') return [{ id: bookingSeatId, showtime_seat_id: showtimeSeatId }];
        if (table === 'showtime_seats') return [{ id: showtimeSeatId, showtime_id: showtimeId, status: 'held', held_by_booking_id: bookingId, hold_expires_at: new Date('2026-12-12T12:10:00Z') }];
        return [];
      },
    });

    const eligible = await getPaymentEligibility(customerTrx, {
      bookingId,
      operation: 'process',
      simulateOutcome: 'succeeded',
      actor: { type: 'customer', userId, authVersion: 2 },
    });
    expect(eligible).toEqual({ bookingId, status: 'pending', amountVnd: 90000 });

    // Stale authVersion -> 401
    await expect(getPaymentEligibility(customerTrx, {
      bookingId, operation: 'access', actor: { type: 'customer', userId, authVersion: 1 },
    })).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });

    // Different customer -> 404 (IDOR protection)
    await expect(getPaymentEligibility(customerTrx, {
      bookingId, operation: 'access', actor: { type: 'customer', userId: randomUUID(), authVersion: 2 },
    })).rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND', status: 404 });

    // Guest owning a guest booking -> allowed
    const guestTrx = makeTrx({
      first: () => ({ id: bookingId, user_id: null, status: 'confirmed', total_amount_vnd: 90000, showtime_id: showtimeId }),
    });
    expect(await getPaymentEligibility(guestTrx, {
      bookingId, operation: 'access', actor: { type: 'guest', bookingId },
    })).toEqual({ bookingId, status: 'confirmed', amountVnd: 90000 });

    // Invalid operation -> 400
    await expect(getPaymentEligibility(guestTrx, {
      bookingId, operation: 'delete', actor: { type: 'guest', bookingId },
    })).rejects.toMatchObject({ code: 'INVALID_PAYMENT_OPERATION', status: 400 });
  });
});

describe('SeatMapService pure unit & Booking HTTP routes (Supertest)', () => {
  it('returns seat map array from SeatMapService and throws 404 when showtime is missing', async () => {
    const repo = {
      findByShowtimeId: vi.fn()
        .mockResolvedValueOnce({ seats: [{ seatId: 's1', rowLabel: 'A', seatNumber: 1, status: 'available' }] })
        .mockResolvedValueOnce(null),
    };
    const service = new SeatMapService(repo);
    expect(await service.getByShowtimeId('st-1')).toEqual({ data: [{ seatId: 's1', rowLabel: 'A', seatNumber: 1, status: 'available' }] });
    await expect(service.getByShowtimeId('st-missing')).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: 404 });
  });

  it('enforces RBAC, strict Authorization header, and no-store on booking/products HTTP endpoints', async () => {
    const app = createApp({ database: authTestDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;

    const malformedAuth = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', 'Token bad-format')
      .send({});
    expect(malformedAuth.status).toBe(401);
    expect(malformedAuth.headers['cache-control']).toBe('no-store');

    const badHoldAuth = await request(app)
      .delete(`/api/v1/bookings/${randomUUID()}/hold`)
      .set('Authorization', 'Basic abc');
    expect(badHoldAuth.status).toBe(401);

    const anonHistory = await request(app).get('/api/v1/bookings/me');
    expect(anonHistory.status).toBe(401);

    const adminHistory = await request(app)
      .get('/api/v1/bookings/me')
      .set('Authorization', bearer({ role: 'admin' }));
    expect(adminHistory.status).toBe(403);

    const customerAdminBookings = await request(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', bearer({ role: 'customer' }));
    expect(customerAdminBookings.status).toBe(403);

    const staffAdminBookings = await request(app)
      .get('/api/v1/admin/bookings')
      .set('Authorization', bearer({ role: 'staff', cinemaId: randomUUID() }));
    expect(staffAdminBookings.status).toBe(403);
  });
});

describe('Booking & SeatMap schema pure unit tests', () => {
  it('validates createBookingSchema and rejects duplicate seatIds or productIds', () => {
    const showtimeId = randomUUID();
    const seatId = randomUUID();
    const productId = randomUUID();

    const valid = createBookingSchema.safeParse({
      showtimeId,
      seatIds: [seatId],
      combos: [{ productId, quantity: 2 }],
    });
    expect(valid.success).toBe(true);

    const dupSeat = createBookingSchema.safeParse({
      showtimeId,
      seatIds: [seatId.toLowerCase(), seatId.toUpperCase()],
    });
    expect(dupSeat.success).toBe(false);

    const dupCombo = createBookingSchema.safeParse({
      showtimeId,
      seatIds: [seatId],
      combos: [{ productId, quantity: 1 }, { productId: productId.toUpperCase(), quantity: 2 }],
    });
    expect(dupCombo.success).toBe(false);

    const emptySeats = createBookingSchema.safeParse({ showtimeId, seatIds: [] });
    expect(emptySeats.success).toBe(false);
  });

  it('validates booking query date ranges, referenceCode, and cancelBookingBodySchema', () => {
    expect(customerBookingHistoryQuerySchema.safeParse({
      fromDate: '2026-12-20',
      toDate: '2026-12-19',
    }).success).toBe(false);

    const adminQuery = adminBookingListQuerySchema.safeParse({
      status: 'confirmed',
      sortBy: 'totalAmountVnd',
      sortOrder: 'asc',
    });
    expect(adminQuery.success).toBe(true);
    expect(adminQuery.data.page).toBe(1);
    expect(adminQuery.data.limit).toBe(20);

    expect(bookingReferenceParamSchema.safeParse({ referenceCode: 'BK-2026-001' }).success).toBe(true);
    expect(bookingReferenceParamSchema.safeParse({ referenceCode: 'bad/code' }).success).toBe(false);

    expect(cancelBookingBodySchema.safeParse({}).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({ lookupId: randomUUID(), code: '123456' }).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({ lookupId: randomUUID(), code: 'abc' }).success).toBe(false);
  });

  it('validates seat-map showtimeIdParamSchema UUID constraint', () => {
    expect(showtimeIdParamSchema.safeParse({ id: randomUUID() }).success).toBe(true);
    expect(showtimeIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });
});
