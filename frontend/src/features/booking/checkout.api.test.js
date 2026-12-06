import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBooking, getProducts, processPayment } from './checkout.api.js';

afterEach(() => vi.unstubAllGlobals());

function response(data, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    json: async () => data,
  };
}

describe('checkout API adapter', () => {
  it('creates a Booking with UUID idempotency metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: { bookingId: 'booking-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await createBooking(
      { showtimeId: 'showtime-1', seatIds: ['seat-1'], combos: [] },
      'customer-token',
      '11111111-1111-4111-8111-111111111111',
    );

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/bookings', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({
        Authorization: 'Bearer customer-token',
        'Idempotency-Key': '11111111-1111-4111-8111-111111111111',
      }),
      body: JSON.stringify({ showtimeId: 'showtime-1', seatIds: ['seat-1'], combos: [] }),
    }));
  });

  it('sends the C-06 Payment request and Guest capability without URL exposure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: { status: 'succeeded' } }));
    vi.stubGlobal('fetch', fetchMock);

    await processPayment({
      bookingId: 'booking-1',
      simulateOutcome: 'succeeded',
      guestCheckoutToken: 'guest-secret',
      idempotencyKey: '22222222-2222-4222-8222-222222222222',
    });

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/payments/process');
    expect(url).not.toContain('guest-secret');
    expect(options.headers).toEqual(expect.objectContaining({
      'Idempotency-Key': '22222222-2222-4222-8222-222222222222',
      'X-Guest-Checkout-Token': 'guest-secret',
    }));
    expect(JSON.parse(options.body)).toEqual({
      bookingId: 'booking-1',
      paymentMethod: 'simulator_card',
      simulateOutcome: 'succeeded',
    });
  });

  it('preserves structured business error codes for retry handling', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({
      error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Payload differs' },
    }, { ok: false, status: 409 })));

    await expect(getProducts()).rejects.toMatchObject({
      message: 'Payload differs',
      code: 'IDEMPOTENCY_CONFLICT',
      status: 409,
    });
  });
});
