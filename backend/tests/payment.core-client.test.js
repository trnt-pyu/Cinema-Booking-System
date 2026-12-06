import { describe, expect, it, vi } from 'vitest';
import { testServiceIdentities } from './helpers/service-identities.js';
import { SERVICE_SCOPES as D12_SCOPES, SERVICE_TOKEN_HEADER as D12_HEADER } from '../src/security/service-token.js';
import { createCorePaymentClient } from '../src/modules/payment/core-client.js';

const payment = {
  bookingId: '44444444-4444-4444-8444-444444444444',
  paymentId: '55555555-5555-4555-8555-555555555555',
  eventId: '55555555-5555-4555-8555-555555555555',
  status: 'succeeded',
  amountVnd: 85000,
  providerReference: 'SIM_PAY_test',
  paidAt: '2026-11-26T00:00:00.000Z',
};
const signingSecret = 'test-only-internal-signing-secret-at-least-32-bytes';
const d12Keys = testServiceIdentities();

describe('Core payment-result client', () => {
  it('sends signed Booking ownership and eligibility checks to Core', async () => {
    const access = {
      bookingId: payment.bookingId,
      operation: 'process',
      simulateOutcome: 'succeeded',
      actor: { type: 'customer', userId: '66666666-6666-4666-8666-666666666666' },
    };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ bookingId: payment.bookingId, status: 'pending', amountVnd: 85000 }),
    });
    const client = createCorePaymentClient({
      baseUrl: 'http://core.test',
      internalApiKey: 'internal-test-key',
      internalSigningSecret: signingSecret,
      serviceIdentity: d12Keys.payment,
      fetchImpl,
    });

    await expect(client.checkBookingPaymentAccess(access)).resolves.toMatchObject({
      bookingId: payment.bookingId,
      amountVnd: 85000,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      `http://core.test/internal/v1/bookings/${payment.bookingId}/payment-access`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Internal-Source': 'payment-service',
          'X-Internal-Event-Id': expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f-]{27}$/i,
          ),
        }),
      }),
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual(access);
    expect(d12Keys.core.verify(fetchImpl.mock.calls[0][1].headers[D12_HEADER], D12_SCOPES.paymentAccess).scope).toBe(D12_SCOPES.paymentAccess);
  });

  it('sends the trusted payment result to the internal Core endpoint', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ bookingId: payment.bookingId, status: 'confirmed', ticketsIssued: 1 }),
    });
    const client = createCorePaymentClient({
      baseUrl: 'http://core.test/',
      internalApiKey: 'internal-test-key',
      internalSigningSecret: signingSecret,
      serviceIdentity: d12Keys.payment,
      fetchImpl,
    });

    await expect(client.confirmPayment(payment)).resolves.toMatchObject({ status: 'confirmed' });
    expect(fetchImpl).toHaveBeenCalledWith(
      `http://core.test/internal/v1/bookings/${payment.bookingId}/payment-result`,
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': 'internal-test-key',
          'X-Internal-Source': 'payment-service',
          'X-Internal-Event-Id': payment.paymentId,
          'X-Internal-Timestamp': expect.stringMatching(/^\d{10}$/),
          'X-Internal-Signature': expect.stringMatching(/^[a-f0-9]{64}$/),
          'X-Request-Id': expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f-]{27}$/i,
          ),
        }),
      }),
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual(payment);
    expect(d12Keys.core.verify(fetchImpl.mock.calls[0][1].headers[D12_HEADER], D12_SCOPES.paymentResult).scope).toBe(D12_SCOPES.paymentResult);
  });

  it('bounds Core confirmation requests with a timeout signal', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ bookingId: payment.bookingId, status: 'confirmed', ticketsIssued: 1 }),
    });
    const client = createCorePaymentClient({
      baseUrl: 'http://core.test',
      internalApiKey: 'internal-test-key',
      internalSigningSecret: signingSecret,
      serviceIdentity: d12Keys.payment,
      timeoutMs: 250,
      fetchImpl,
    });

    await client.confirmPayment(payment);
    const options = fetchImpl.mock.calls[0][1];
    expect(options.signal).toBeInstanceOf(globalThis.AbortSignal);
    expect(options.signal.aborted).toBe(false);
  });

  it('maps connection failures and Core rejection into explicit errors', async () => {
    const connectionClient = createCorePaymentClient({
      baseUrl: 'http://core.test',
      internalApiKey: 'internal-test-key',
      internalSigningSecret: signingSecret,
      serviceIdentity: d12Keys.payment,
      fetchImpl: vi.fn().mockRejectedValue(new Error('offline')),
    });
    await expect(connectionClient.confirmPayment(payment)).rejects.toMatchObject({
      code: 'CORE_CONFIRMATION_UNAVAILABLE',
      status: 503,
    });

    const rejectedClient = createCorePaymentClient({
      baseUrl: 'http://core.test',
      internalApiKey: 'internal-test-key',
      internalSigningSecret: signingSecret,
      serviceIdentity: d12Keys.payment,
      fetchImpl: vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          error: { code: 'BOOKING_HOLD_EXPIRED', message: 'Hold expired' },
        }),
      }),
    });
    await expect(rejectedClient.confirmPayment(payment)).rejects.toMatchObject({
      code: 'BOOKING_HOLD_EXPIRED',
      status: 409,
    });
  });
});
