import { describe, expect, it } from 'vitest';
import { createBookingSchema } from '../src/modules/booking/booking.schema.js';
import { BookingService } from '../src/modules/booking/booking.service.js';
import {
  BookingRepository,
  signGuestCheckoutToken,
} from '../src/modules/booking/booking.repository.js';

describe('C-04 seat hold', () => {
  it('requires guestInfo or authenticated customer', async () => {
    const service = new BookingService({
      async createSeatHold() {
        throw new Error('should not be called');
      },
    });
    await expect(service.createBooking({
      showtimeId: '11111111-1111-4111-8111-111111111111',
      seatIds: ['22222222-2222-4222-8222-222222222222'],
    })).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
  });

  it('accepts Guest and Customer hold payloads', () => {
    const base = {
      showtimeId: '11111111-1111-4111-8111-111111111111',
      seatIds: ['22222222-2222-4222-8222-222222222222'],
    };
    expect(createBookingSchema.safeParse({
      ...base,
      guestInfo: {
        fullName: 'Nguyen Van A',
        email: 'guest@example.com',
        phone: '0901234567',
      },
    }).success).toBe(true);
    expect(createBookingSchema.safeParse(base).success).toBe(true);
  });

  it('rejects guest details on authenticated customer bookings', async () => {
    const service = new BookingService({ createSeatHold: () => { throw new Error('unexpected'); } });
    await expect(service.createBooking({ guestInfo: {} }, { userId: 'customer' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });

  it('rejects duplicate combo IDs irrespective of UUID casing', () => {
    const productId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const result = createBookingSchema.safeParse({
      showtimeId: '11111111-1111-4111-8111-111111111111',
      seatIds: ['22222222-2222-4222-8222-222222222222'],
      combos: [
        { productId, quantity: 1 },
        { productId: productId.toUpperCase(), quantity: 1 },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('does not issue a Guest token that expires in the current second', () => {
    const originalSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
    process.env.BOOKING_ACCESS_TOKEN_SECRET = 'guest-token-expiry-test-at-least-32-bytes';
    try {
      const bookingId = '11111111-1111-4111-8111-111111111111';
      expect(() => signGuestCheckoutToken(
        bookingId,
        new Date('2026-12-05T00:00:00.900Z'),
        new Date('2026-12-05T00:00:00.100Z'),
      )).toThrowError(expect.objectContaining({
        status: 409,
        code: 'BOOKING_HOLD_EXPIRED',
      }));

      const futureExpiry = new Date('2026-12-05T00:00:01.000Z');
      const token = signGuestCheckoutToken(
        bookingId,
        futureExpiry,
        new Date('2026-12-05T00:00:00.100Z'),
      );
      expect(token.split('.')[1]).toBe(String(Math.floor(futureExpiry.getTime() / 1000)));
    } finally {
      if (originalSecret === undefined) delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
      else process.env.BOOKING_ACCESS_TOKEN_SECRET = originalSecret;
    }
  });

  it('uses the supplied database time for the repository token path', () => {
    const secret = 'repository-guest-token-test-at-least-32-bytes';
    const repository = new BookingRepository(null, {
      bookingAccessTokenSecret: secret,
    });
    const bookingId = '11111111-1111-4111-8111-111111111111';

    expect(() => repository.createGuestCheckoutToken(
      bookingId,
      new Date('2026-12-05T00:00:00.900Z'),
      new Date('2026-12-05T00:00:00.100Z'),
    )).toThrowError(expect.objectContaining({
      status: 409,
      code: 'BOOKING_HOLD_EXPIRED',
    }));

    expect(repository.createGuestCheckoutToken(
      bookingId,
      new Date('2026-12-05T00:00:01.000Z'),
      new Date('2026-12-05T00:00:00.100Z'),
    ).split('.')[1]).toBe('1796428801');
  });
});
