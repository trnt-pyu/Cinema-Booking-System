import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPaymentCancellationClient } from '../src/modules/booking/payment-cancellation.client.js';
import { testServiceIdentities } from './helpers/service-identities.js';

const bookingId = randomUUID();
const intentId = randomUUID();
const paymentId = randomUUID();
const reservationVersion = randomUUID();
const binding = { bookingId, intentId, paymentId, amountVnd: 85000, reservationVersion };

function client(response) {
  return createPaymentCancellationClient({
    baseUrl: 'http://127.0.0.1:3001',
    internalApiKey: 'test-api-key-at-least-thirty-two-bytes',
    internalHmacSecret: 'test-hmac-key-at-least-thirty-two-bytes',
    serviceIdentity: testServiceIdentities().core,
    fetchImpl: async () => response,
  });
}

describe('Payment cancellation response validation', () => {
  it('rejects a reservation with a different booking or malformed amount', async () => {
    for (const result of [
      { status: 'reserved', ...binding, bookingId: randomUUID() },
      { status: 'reserved', ...binding, amountVnd: -1 },
    ]) {
      await expect(client(Response.json(result)).reserve({ bookingId, intentId }))
        .rejects.toMatchObject({ code: 'REFUND_OUTCOME_UNKNOWN', definitive: false });
    }
  });

  it('accepts only a committed refund with the expected binding and valid timestamp', async () => {
    const result = {
      status: 'refunded', ...binding, refundId: randomUUID(), refundedAt: new Date().toISOString(),
    };
    expect(await client(Response.json(result)).refund(binding)).toEqual(result);
    for (const invalid of [
      { ...result, reservationVersion: randomUUID() },
      { ...result, amountVnd: 1 },
      { ...result, refundedAt: '2026-01-01' },
    ]) {
      await expect(client(Response.json(invalid)).refund(binding))
        .rejects.toMatchObject({ code: 'REFUND_OUTCOME_UNKNOWN', definitive: false });
    }
  });
});
