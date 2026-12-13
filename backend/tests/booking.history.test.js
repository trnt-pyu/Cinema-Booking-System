import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { BookingError, BookingService } from '../src/modules/booking/booking.service.js';
import {
  adminBookingListQuerySchema,
  customerBookingHistoryQuerySchema,
} from '../src/modules/booking/booking.schema.js';
import { TEST_JWT_SECRET, bearer, fixtureUsers } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

const cinemaA = '11111111-1111-4111-8111-111111111111';
const cinemaB = '22222222-2222-4222-8222-222222222222';
const customerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const customerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function bookingRow(overrides = {}) {
  return {
    booking_id: '33333333-3333-4333-8333-333333333333',
    reference_code: 'BK-33333333',
    status: 'confirmed',
    total_amount_vnd: 180000,
    created_at: '2026-12-01T10:00:00.000Z',
    user_id: customerA,
    guest_email: null,
    guest_full_name: null,
    showtime_id: '44444444-4444-4444-8444-444444444444',
    starts_at: '2026-12-05T13:00:00.000Z',
    movie_title: 'Mai',
    room_name: 'Phòng 1',
    cinema_id: cinemaA,
    cinema_name: 'Cinema A',
    seats: [{
      row_label: 'A',
      seat_number: '1',
      seat_type: 'standard',
      unit_price_vnd: 180000,
    }],
    items: [],
    payment: null,
    tickets: [],
    ...overrides,
  };
}

function resultFor(rows = [bookingRow()]) {
  return {
    rows,
    pagination: {
      page: 1,
      limit: 20,
      total: rows.length,
      totalPages: rows.length ? 1 : 0,
    },
    statusRows: [{
      status: 'confirmed',
      count: rows.length,
      totalAmountVnd: rows.reduce((sum, row) => sum + row.total_amount_vnd, 0),
    }],
  };
}

describe('C-08 booking history schemas', () => {
  it('parses pagination and filters while rejecting unknown fields and invalid dates', () => {
    expect(customerBookingHistoryQuerySchema.parse({
      status: 'confirmed',
      page: '2',
      limit: '10',
    })).toMatchObject({ status: 'confirmed', page: 2, limit: 10 });
    expect(customerBookingHistoryQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(customerBookingHistoryQuerySchema.safeParse({ fromDate: '2026-02-29' }).success).toBe(false);
    expect(customerBookingHistoryQuerySchema.safeParse({ cinemaId: cinemaA }).success).toBe(false);
    expect(adminBookingListQuerySchema.parse({
      cinemaId: cinemaA,
      query: ' bk ',
      sortBy: 'totalAmountVnd',
      sortOrder: 'asc',
    })).toMatchObject({
      query: 'bk',
      sortBy: 'totalAmountVnd',
      sortOrder: 'asc',
    });
    expect(adminBookingListQuerySchema.safeParse({ sortBy: 'guestEmail' }).success).toBe(false);
    expect(adminBookingListQuerySchema.safeParse({
      fromDate: '2026-12-10',
      toDate: '2026-12-09',
    }).success).toBe(false);
  });
});

describe('C-08 BookingService authorization and serialization', () => {
  let repository;
  let service;

  beforeEach(() => {
    repository = {
      listBookings: vi.fn(async () => resultFor()),
      findCustomerBooking: vi.fn(async (referenceCode, userId) => (
        referenceCode === 'BK-33333333' && userId === customerA ? bookingRow() : null
      )),
    };
    service = new BookingService(repository);
  });

  it('always scopes Customer history to the authenticated user and does not expose owner IDs', async () => {
    const response = await service.getCustomerHistory(
      { status: 'confirmed', page: 1, limit: 20 },
      { role: 'customer', userId: customerA },
    );
    expect(repository.listBookings).toHaveBeenCalledWith(expect.objectContaining({
      userId: customerA,
      status: 'confirmed',
    }));
    expect(response.data[0]).not.toHaveProperty('userId');
    expect(response.data[0]).not.toHaveProperty('customer');
    expect(response.data[0].payment).toBeNull();
    expect(response.data[0].tickets).toEqual({
      count: 0,
      byStatus: { valid: 0, used: 0, cancelled: 0 },
    });
  });

  it('masks short guest email local parts without exposing the full username', () => {
    expect(BookingService.maskEmail('a@example.com')).toBe('*@example.com');
    expect(BookingService.maskEmail('ab@example.com')).toBe('a*@example.com');
    expect(BookingService.maskEmail('abc@example.com')).toBe('a**@example.com');
    expect(BookingService.maskEmail('long@example.com')).toBe('lo**@example.com');
  });

  it('prevents IDOR on detail by requiring the owner in the repository lookup', async () => {
    await expect(service.getCustomerBooking('BK-33333333', {
      role: 'customer',
      userId: customerB,
    })).rejects.toMatchObject({ status: 404, code: 'BOOKING_NOT_FOUND' });
    expect(repository.findCustomerBooking).toHaveBeenCalledWith('BK-33333333', customerB);
  });

  it('adds the latest cancellation intent to the owner detail only, never to lists', async () => {
    repository.findCustomerBooking.mockResolvedValueOnce({ ...bookingRow(), cancellation_status: 'refund_pending' });
    const detail = await service.getCustomerBooking('BK-33333333', { role: 'customer', userId: customerA });
    expect(detail.data.cancellation).toEqual({ status: 'refund_pending' });
    repository.findCustomerBooking.mockResolvedValueOnce({ ...bookingRow(), cancellation_status: null });
    const none = await service.getCustomerBooking('BK-33333333', { role: 'customer', userId: customerA });
    expect(none.data.cancellation).toBeNull();
    const list = await service.getCustomerHistory({ page: 1, limit: 20 }, { role: 'customer', userId: customerA });
    expect(list.data[0]).not.toHaveProperty('cancellation');
  });

  it('restricts manager lists to all assigned cinemas or one explicitly allowed cinema', async () => {
    await service.getManagedBookings(
      { page: 1, limit: 20 },
      { role: 'manager', cinemaIds: [cinemaA, cinemaB] },
    );
    expect(repository.listBookings).toHaveBeenLastCalledWith(expect.objectContaining({
      cinemaIds: [cinemaA, cinemaB],
    }));

    await service.getManagedBookings(
      { cinemaId: cinemaB, page: 1, limit: 20 },
      { role: 'manager', cinemaIds: [cinemaA, cinemaB] },
    );
    expect(repository.listBookings).toHaveBeenLastCalledWith(expect.objectContaining({
      cinemaIds: [cinemaB],
    }));
  });

  it('rejects an unassigned manager and a manager requesting another cinema', async () => {
    await expect(service.getManagedBookings(
      { page: 1, limit: 20 },
      { role: 'manager', cinemaIds: [] },
    )).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_CINEMA_SCOPE' });
    await expect(service.getManagedBookings(
      { cinemaId: cinemaB, page: 1, limit: 20 },
      { role: 'manager', cinemaIds: [cinemaA] },
    )).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_CINEMA_SCOPE' });
  });

  it('allows Admin system-wide data and keeps guest PII masked in admin lists', async () => {
    repository.listBookings.mockResolvedValueOnce(resultFor([
      bookingRow({
        user_id: null,
        guest_email: 'private@example.com',
        guest_full_name: 'Nguyen Van A',
      }),
    ]));
    const response = await service.getManagedBookings(
      { page: 1, limit: 20 },
      { role: 'admin' },
    );
    expect(repository.listBookings).toHaveBeenCalledWith(expect.objectContaining({
      cinemaIds: undefined,
      includeSummary: true,
    }));
    expect(response.data[0].customer.emailMasked).toBe('pr*****@example.com');
    expect(response.data[0].customer).not.toHaveProperty('phone');
    expect(response.summary).toMatchObject({
      totalBookings: 1,
      confirmedRevenueVnd: 180000,
      byStatus: { confirmed: 1 },
    });
  });

  it('keeps Booking status authoritative while exposing independent payment confirmation state', async () => {
    repository.listBookings.mockResolvedValueOnce(resultFor([
      bookingRow({
        status: 'pending',
        payment: {
          payment_status: 'succeeded',
          confirmation_status: 'processing',
        },
      }),
    ]));
    const response = await service.getManagedBookings(
      { page: 1, limit: 20 },
      { role: 'admin' },
    );
    expect(response.data[0]).toMatchObject({
      status: 'pending',
      payment: {
        status: 'succeeded',
        confirmationStatus: 'processing',
      },
    });
  });

  it('fails closed when managed-booking actor context is missing', async () => {
    await expect(service.getManagedBookings(
      { page: 1, limit: 20 },
      undefined,
    )).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' });
  });
});

describe('C-08 booking HTTP authorization', () => {
  let app;
  let service;

  beforeEach(() => {
    fixtureUsers.set(customerA, { role: 'customer', cinemaId: null });
    fixtureUsers.set(customerB, { role: 'customer', cinemaId: null });
    service = {
      getCustomerHistory: vi.fn(async (_filters, actor) => ({
        data: [{ bookingId: actor.userId }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })),
      getCustomerBooking: vi.fn(async (referenceCode, actor) => {
        if (actor.userId !== customerA) {
          throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Booking không thuộc tài khoản hiện tại.');
        }
        return { data: { referenceCode } };
      }),
      getManagedBookings: vi.fn(async () => ({
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        summary: { totalBookings: 0, byStatus: {}, confirmedRevenueVnd: 0 },
      })),
    };
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.set('bookingService', service);
  });

  it('requires Customer authentication for history and hides booking details from non-owners', async () => {
    const unauthenticated = await request(app).get('/api/v1/bookings/me');
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers['cache-control']).toBe('no-store');
    const guestDetail = await request(app).get('/api/v1/bookings/BK-33333333');
    expect(guestDetail.status).toBe(401);
    expect(guestDetail.headers['cache-control']).toBe('no-store');

    const customer = await request(app)
      .get('/api/v1/bookings/me?status=confirmed')
      .set('Authorization', bearer({ userId: customerA, role: 'customer' }));
    expect(customer.status).toBe(200);
    expect(customer.headers['cache-control']).toBe('no-store');
    expect(service.getCustomerHistory).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'confirmed' }),
      expect.objectContaining({ userId: customerA, role: 'customer' }),
    );

    const nonOwner = await request(app)
      .get('/api/v1/bookings/BK-33333333')
      .set('Authorization', bearer({ userId: customerB, role: 'customer' }));
    expect(nonOwner.status).toBe(404);
    expect(nonOwner.headers['cache-control']).toBe('no-store');
    expect(nonOwner.body.error.code).toBe('BOOKING_NOT_FOUND');
  });

  it('returns validation errors for unsupported sort, invalid ranges and excessive limits', async () => {
    for (const url of [
      '/api/v1/admin/bookings?sortBy=guest_email',
      '/api/v1/admin/bookings?fromDate=2026-12-10&toDate=2026-12-09',
      '/api/v1/admin/bookings?limit=101',
    ]) {
      const response = await request(app)
        .get(url)
        .set('Authorization', bearer({ role: 'admin' }));
      expect(response.status).toBe(400);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('allows Admin and Manager but rejects Staff and Customer on managed booking routes', async () => {
    for (const role of ['admin', 'manager']) {
      const response = await request(app)
        .get('/api/v1/admin/bookings')
        .set('Authorization', bearer({ role, cinemaId: role === 'manager' ? cinemaA : null }));
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
    }
    for (const role of ['staff', 'customer']) {
      const response = await request(app)
        .get('/api/v1/admin/bookings')
        .set('Authorization', bearer({ role, cinemaId: cinemaA }));
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
    }
  });
});
