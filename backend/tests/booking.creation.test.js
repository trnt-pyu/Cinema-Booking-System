import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createBookingSchema } from '../src/modules/booking/booking.schema.js';
import { BookingService } from '../src/modules/booking/booking.service.js';

const basePayload = {
  showtimeId: '11111111-1111-4111-8111-111111111111',
  seatIds: ['22222222-2222-4222-8222-222222222222'],
  combos: [],
};

describe('C-05 booking creation', () => {
  it('rejects duplicate seat IDs irrespective of UUID casing', () => {
    const seatId = '22222222-2222-4222-8222-222222222222';
    expect(createBookingSchema.safeParse({
      ...basePayload,
      seatIds: [seatId, seatId.toUpperCase()],
    }).success).toBe(false);
  });

  it('rejects client-supplied prices and total amounts', () => {
    expect(createBookingSchema.safeParse({
      ...basePayload,
      totalAmountVnd: 1,
      guestInfo: {
        fullName: 'Guest',
        email: 'guest@example.com',
        phone: '0901234567',
      },
    }).success).toBe(false);
    expect(createBookingSchema.safeParse({
      ...basePayload,
      combos: [{
        productId: '33333333-3333-4333-8333-333333333333',
        quantity: 2,
        unitPriceVnd: 1,
      }],
      guestInfo: {
        fullName: 'Guest',
        email: 'guest@example.com',
        phone: '0901234567',
      },
    }).success).toBe(false);
  });

  it('rejects duplicate combo IDs and invalid quantities', () => {
    const combo = {
      productId: '33333333-3333-4333-8333-333333333333',
      quantity: 1,
    };
    expect(createBookingSchema.safeParse({
      ...basePayload,
      combos: [combo, combo],
    }).success).toBe(false);
    expect(createBookingSchema.safeParse({
      ...basePayload,
      combos: [{ ...combo, quantity: 0 }],
    }).success).toBe(false);
    expect(createBookingSchema.safeParse({
      ...basePayload,
      combos: [combo, { ...combo, productId: combo.productId.toUpperCase() }],
    }).success).toBe(false);
    expect(createBookingSchema.safeParse({
      ...basePayload,
      combos: [{ ...combo, quantity: 11 }],
    }).success).toBe(false);
  });

  it('rejects guestInfo on authenticated customer checkout', async () => {
    const service = new BookingService({
      async createSeatHold() {
        throw new Error('repository must not be called');
      },
    });
    await expect(service.createBooking({
      ...basePayload,
      guestInfo: {
        fullName: 'Guest',
        email: 'guest@example.com',
        phone: '0901234567',
      },
    }, {
      userId: '44444444-4444-4444-8444-444444444444',
      role: 'customer',
    })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('maps product catalog without database column names', async () => {
    const service = new BookingService({
      async listProducts() {
        return [{
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Combo đơn',
          price_vnd: 79000,
          image_url: null,
        }];
      },
    });
    await expect(service.listProducts()).resolves.toEqual({
      data: [{
        productId: '33333333-3333-4333-8333-333333333333',
        name: 'Combo đơn',
        priceVnd: 79000,
        imageUrl: null,
      }],
    });
  });

  it('does not log database details when the product catalog fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const database = () => { throw new Error('SELECT products; password=secret'); };
      const response = await request(createApp({ database })).get('/api/v1/products');
      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
      expect(log).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledWith(
        'PRODUCT_LIST_ERROR',
        expect.objectContaining({ event: 'PRODUCT_LIST_ERROR', errorName: 'Error' }),
      );
    } finally {
      log.mockRestore();
    }
  });
});
