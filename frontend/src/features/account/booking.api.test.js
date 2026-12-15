import { afterEach, expect, it, vi } from 'vitest';
import { bookingApi, readBookingList } from './booking.api.js';
import { normalizeBooking } from './normalizeBooking.js';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(payload) {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const authenticatedGet = {
  method: 'GET',
  credentials: 'include',
  headers: { Authorization: 'Bearer test-token' },
};

it.each([
  [undefined, 'page=1&limit=10'],
  [{ page: 2, limit: 5, status: 'confirmed' }, 'page=2&limit=5&status=confirmed'],
  [{ page: '2&other=1', limit: '5/6', status: 'pending&limit=20' }, 'page=2%26other%3D1&limit=5%2F6'],
  [{ status: 'constructor' }, 'page=1&limit=10'],
])('requests a raw authenticated list with %j', async (options, query) => {
  const payload = { data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } };
  const fetch = stubFetch(payload);
  expect(await bookingApi.listMine(options, 'test-token')).toBe(payload);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/bookings/me?' + query, authenticatedGet);
});

it('encodes the detail reference and unwraps data', async () => {
  const data = { referenceCode: 'Mã/A?B#C%+' };
  const fetch = stubFetch({ data });
  expect(await bookingApi.detail(data.referenceCode, 'test-token')).toBe(data);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/bookings/M%C3%A3%2FA%3FB%23C%25%2B', authenticatedGet);
});

it('uses server pagination when present and rejects an unsupported list envelope', () => {
  const pagination = { page: 2, limit: 5, total: 11, totalPages: 3 };
  expect(readBookingList({ data: [{}], pagination })).toEqual({ bookings: [{}], pagination });
  expect(readBookingList({ data: [] })).toEqual({ bookings: [], pagination: null });
  expect(readBookingList({ data: [], pagination: { ...pagination, page: '2' } }).pagination).toBeNull();
  expect(() => readBookingList({ data: {} })).toThrow();
});

const startsAt = '2026-12-06T17:00:00.000Z';
const required = { referenceCode: 'ABC123', status: 'pending', totalAmountVnd: 0 };
const minimal = {
  ...required,
  bookingId: null, usedTickets: null, cancelledTickets: null,
  seatCount: null, holdExpiresAt: null, posterUrl: null, movieTitle: null, cinemaName: null, roomName: null,
  startsAt: null, seats: [], combos: [], paymentStatus: null, confirmationStatus: null,
  cancellationStatus: null,
};

it('normalizes all flat fields and strips unrelated data', () => {
  expect(normalizeBooking({
    ...required, movieTitle: 'Phim', cinemaName: 'Rạp', roomName: 'P1', startsAt,
    seatCount: 2, holdExpiresAt: startsAt, seats: ['A1', { label: 'A2' }, null, 3],
    combos: [null, { name: 'Bắp', quantity: 2 }, { name: 'Bắp' }],
    payment: { status: 'pending' }, confirmationStatus: 'processing', guestEmail: 'test@example.test',
  })).toEqual({
    ...minimal, movieTitle: 'Phim', cinemaName: 'Rạp', roomName: 'P1', startsAt,
    seatCount: 2, holdExpiresAt: startsAt, seats: ['A1', 'A2'], combos: [{ name: 'Bắp', quantity: 2 }],
    paymentStatus: 'pending', confirmationStatus: 'processing',
  });
});

it('normalizes a minimal DTO without inventing optional data', () => {
  expect(normalizeBooking(required)).toEqual(minimal);
});

it('accepts nested names, showtime and payment and preserves an unfamiliar status for neutral display', () => {
  expect(normalizeBooking({
    booking: {
      ...required, status: 'unexpected', movie: { title: 'Phim' }, cinema: { name: 'Rạp' },
      room: { name: 'P1' }, showtime: { startsAt },
    },
    payment: { status: 'refunded', confirmationStatus: 'refunded' },
  })).toEqual({
    ...minimal, status: 'unexpected', movieTitle: 'Phim', cinemaName: 'Rạp', roomName: 'P1',
    startsAt, paymentStatus: 'refunded', confirmationStatus: 'refunded',
  });
});

it('reads the booking-history API shape: showtime.* names, seats with labels and items as combos', () => {
  expect(normalizeBooking({
    ...required, seatCount: 2,
    showtime: { showtimeId: 'x', posterUrl: '/posters/test.jpg', startsAt, movieTitle: 'Phim', cinemaId: 'c', cinemaName: 'Rạp', roomName: 'P1' },
    seats: [{ label: 'A1', seatType: 'standard', unitPriceVnd: 1 }, { label: 'A2' }],
    items: [{ name: 'Bắp', quantity: 2, unitPriceVnd: 5 }, { name: 'Lỗi', quantity: -1 }],
  })).toEqual({
    ...minimal, posterUrl: '/posters/test.jpg', seatCount: 2, movieTitle: 'Phim', cinemaName: 'Rạp', roomName: 'P1', startsAt,
    seats: ['A1', 'A2'], combos: [{ name: 'Bắp', quantity: 2 }],
  });
});

it.each([undefined, null, 42, 'invalid', [], {
  referenceCode: {}, status: [], totalAmountVnd: '0', seatCount: -1, holdExpiresAt: 'invalid',
  movie: { title: [] }, seats: {}, combos: [{ name: 'Bắp', quantity: {} }], payment: false,
}])('ignores malformed input %j', (value) => {
  expect(normalizeBooking(value)).toEqual({ ...minimal, referenceCode: null, status: null, totalAmountVnd: null });
});
