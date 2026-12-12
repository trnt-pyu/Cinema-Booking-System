import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelBookingBodySchema } from '../src/modules/booking/booking.schema.js';
import { createPaymentRefundClient } from '../src/modules/booking/payment-refund.client.js';
import { createCancellationNotifier } from '../src/modules/notification/cancellation.notifier.js';
import { testServiceIdentities } from './helpers/service-identities.js';
import {
  SERVICE_SCOPES,
  SERVICE_TOKEN_HEADER,
} from '../src/security/service-token.js';

afterEach(() => vi.unstubAllGlobals());

describe('booking cancellation contract', () => {
  const identities = testServiceIdentities();
  const serviceIdentity = identities.core;

  it('uses the D11 adapter without constructing SMTP and fails closed on partial configuration', async () => {
    const sendCancellation = vi.fn();
    const cancellationNotifier = vi.fn(() => ({ sendCancellation }));
    const mailerFactory = vi.fn();
    const notifier = createCancellationNotifier({
      businessNotifications: { cancellationNotifier },
      requestId: 'request-id',
      mailerFactory,
      env: { D11_NOTIFICATION_URL: 'http://notification-service:3002' },
    });
    await notifier.sendCancellation({ email: 'guest@example.test' }, 'intent-id');
    expect(cancellationNotifier).toHaveBeenCalledWith({ requestId: 'request-id' });
    expect(sendCancellation).toHaveBeenCalledWith({ email: 'guest@example.test', intentId: 'intent-id' });
    expect(mailerFactory).not.toHaveBeenCalled();
    expect(() => createCancellationNotifier({
      env: { D11_INTERNAL_API_KEY: 'partial' },
      mailerFactory,
    })).toThrow('Incomplete Core Notification configuration');
    expect(() => createCancellationNotifier({
      env: { NOTIFICATION_SERVICE_URL: 'http://legacy-notification:3002' },
      mailerFactory,
    })).toThrow('NOTIFICATION_SERVICE_URL is unsupported');
    expect(mailerFactory).not.toHaveBeenCalled();
  });

  it('accepts an empty Customer body or a complete Guest OTP body', () => {
    expect(cancelBookingBodySchema.safeParse({}).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({
      lookupId: '11111111-1111-4111-8111-111111111111',
      code: '123456',
    }).success).toBe(true);
    expect(cancelBookingBodySchema.safeParse({
      lookupId: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(false);
    expect(cancelBookingBodySchema.safeParse({ referenceCode: 'BK-1234' }).success).toBe(false);
  });

  it('uses the stable payment refund key and maps confirmed refunds', async () => {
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
      serviceIdentity,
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
    expect(identities.payment.verify(
      options.headers[SERVICE_TOKEN_HEADER],
      SERVICE_SCOPES.refund,
    ).scope).toBe(SERVICE_SCOPES.refund);
  });

  it('treats only explicit REFUND_FAILED as definitive', async () => {
    const client = createPaymentRefundClient({
      baseUrl: 'http://payment-service:3001',
      internalApiKey: 'cancellation-test-internal-key-at-least-32-bytes',
      serviceIdentity,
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
    })).rejects.toMatchObject({ code: 'REFUND_FAILED', definitive: true });
  });

  it('keeps lost refund responses indeterminate', async () => {
    const client = createPaymentRefundClient({
      baseUrl: 'http://payment-service:3001',
      internalApiKey: 'cancellation-test-internal-key-at-least-32-bytes',
      serviceIdentity,
      fetchImpl: vi.fn().mockRejectedValue(new Error('timeout')),
    });
    await expect(client.refund({
      paymentId: '22222222-2222-4222-8222-222222222222',
      bookingId: '11111111-1111-4111-8111-111111111111',
      amountVnd: 180000,
      idempotencyKey: 'refund:22222222-2222-4222-8222-222222222222',
    })).rejects.toMatchObject({ code: 'REFUND_OUTCOME_UNKNOWN', definitive: false });
  });
});
