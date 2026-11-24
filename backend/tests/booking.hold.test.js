import { describe, expect, it } from 'vitest';
import { createBookingSchema, processPaymentSchema } from '../src/modules/booking/booking.schema.js';
import { BookingService } from '../src/modules/booking/booking.service.js';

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

  it('rejects duplicate combo products', () => {
    expect(createBookingSchema.safeParse({
      showtimeId: '11111111-1111-4111-8111-111111111111',
      seatIds: ['22222222-2222-4222-8222-222222222222'],
      combos: [
        { productId: '33333333-3333-4333-8333-333333333333', quantity: 1 },
        { productId: '33333333-3333-4333-8333-333333333333', quantity: 2 },
      ],
    }).success).toBe(false);
  });

  it('requires a payment result and valid idempotency payload', () => {
    expect(processPaymentSchema.safeParse({
      bookingId: '11111111-1111-4111-8111-111111111111',
      result: 'success',
    }).success).toBe(true);
    expect(processPaymentSchema.safeParse({
      bookingId: '11111111-1111-4111-8111-111111111111',
      result: 'pending',
    }).success).toBe(false);
  });
});
