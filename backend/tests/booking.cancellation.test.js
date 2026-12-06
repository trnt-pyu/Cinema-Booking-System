import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelBookingBodySchema } from '../src/modules/booking/booking.schema.js';
import {
  createPaymentRefundClient,
} from '../src/modules/booking/payment-refund.client.js';

afterEach(() => vi.unstubAllGlobals());

describe('booking cancellation contract', () => {
  it('accepts only Customer empty-body or complete Guest OTP input', () => {
    expect(cancelBookingBodySchema.safeParse({}).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({
      lookupId: '11111111-1111-4111-8111-111111111111',
      code: '123456',
    }).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({
      lookupId: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(false);
    expect(cancelBookingBodySchema.safeParse({
      referenceCode: 'BK-1234',
    }).success).toBe(false);
  });

  it('uses the stable refund idempotency key and maps confirmed refunds', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        refundId: 'refund-1',
        paymentId: '22222222-2222-4222-8222-222222222222',
        status: 'refunded',
        refundedAt: '2026-12-06T09:00:00.000Z',
      }),
    });
    const client = createPaymentRefundClient({
      baseUrl: 'http://payment-service:3001',
      internalApiKey: 'cancellation-test-internal-key-at-least-32-bytes',
      fetchImpl,
    });
    const result = await client.refund({
      paymentId: '22222222-2222-4222-8222-222222222222',
      bookingId: '11111111-1111-4111-8111-111111111111',
      amountVnd: 180000,
      idempotencyKey: 'refund:22222222-2222-4222-8222-222222222222',
    });

    expect(result.status).toBe('refunded');
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://payment-service:3001/internal/v1/payments/refund');
    expect(options.headers['Idempotency-Key']).toBe(
      'refund:22222222-2222-4222-8222-222222222222',
    );
  });

  it('only treats an explicit REFUND_FAILED rejection as definitive', async () => {
    const client = createPaymentRefundClient({
      baseUrl: 'http://payment-service:3001',
      internalApiKey: 'cancellation-test-internal-key-at-least-32-bytes',
      fetchImpl: vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: async () => ({ error: { code: 'REFUND_FAILED' } }),
      }),
    });
    await expect(client.refund({
      paymentId: '22222222-2222-4222-8222-222222222222',
      bookingId: '11111111-1111-4111-8111-111111111111',
      amountVnd: 180000,
      idempotencyKey: 'refund:22222222-2222-4222-8222-222222222222',
    })).rejects.toMatchObject({
      code: 'REFUND_FAILED',
      definitive: true,
    });
  });

  it('does not turn a lost response into definitive refund failure', async () => {
    const client = createPaymentRefundClient({
      baseUrl: 'http://payment-service:3001',
      internalApiKey: 'cancellation-test-internal-key-at-least-32-bytes',
      fetchImpl: vi.fn().mockRejectedValue(new Error('timeout')),
    });
    await expect(client.refund({
      paymentId: '22222222-2222-4222-8222-222222222222',
      bookingId: '11111111-1111-4111-8111-111111111111',
      amountVnd: 180000,
      idempotencyKey: 'refund:22222222-2222-4222-8222-222222222222',
    })).rejects.toEqual(expect.objectContaining({
      code: 'REFUND_OUTCOME_UNKNOWN',
      definitive: false,
    }));
  });
});
