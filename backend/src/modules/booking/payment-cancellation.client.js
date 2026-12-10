import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { signInternalRequest } from '../payment/internal-signing.js';
import { signRequestCorrelation } from '../../security/request-correlation.js';
import { SERVICE_SCOPES, SERVICE_TOKEN_HEADER } from '../../security/service-token.js';
import { PaymentRefundError } from './payment-refund.client.js';

const uuid = z.uuid();
const pendingReservation = z.object({ status: z.literal('pending'), bookingId: uuid, intentId: uuid }).strict();
const reserved = pendingReservation.extend({
  status: z.literal('reserved'), paymentId: uuid, amountVnd: z.number().int().nonnegative().safe(), reservationVersion: uuid,
});
const pendingRefund = z.object({
  status: z.literal('pending'), bookingId: uuid, intentId: uuid, paymentId: uuid, reservationVersion: uuid,
}).strict();
const refunded = pendingRefund.extend({
  status: z.literal('refunded'), amountVnd: z.number().int().nonnegative().safe(),
  refundId: uuid, refundedAt: z.iso.datetime({ offset: true }),
});

export function createPaymentCancellationClient({
  baseUrl = process.env.PAYMENT_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  internalHmacSecret = process.env.INTERNAL_HMAC_SECRET,
  serviceIdentity,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  let url;
  try { url = new URL(baseUrl); } catch { throw new PaymentRefundError('CANCELLATION_UNAVAILABLE', 'Payment URL is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
    || url.pathname !== '/' || typeof internalApiKey !== 'string' || Buffer.byteLength(internalApiKey) < 32
    || typeof internalHmacSecret !== 'string' || Buffer.byteLength(internalHmacSecret) < 32
    || typeof serviceIdentity?.issue !== 'function' || typeof fetchImpl !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new PaymentRefundError('CANCELLATION_UNAVAILABLE', 'Payment cancellation transport is not configured');
  }

  async function send(path, scope, payload, idempotencyKey) {
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = signInternalRequest({
      body, source: 'core-service', eventId: payload.intentId, timestamp, method: 'POST', path,
    }, internalHmacSecret);
    const requestId = randomUUID();
    let response;
    try {
      response = await fetchImpl(new URL(path, url).href, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': internalApiKey,
          [SERVICE_TOKEN_HEADER]: serviceIdentity.issue(scope),
          'X-Internal-Source': 'core-service',
          'X-Internal-Event-Id': payload.intentId,
          'X-Internal-Timestamp': timestamp,
          'X-Internal-Signature': signature,
          'X-Request-Id': requestId,
          'X-Internal-Request-Id-Proof': signRequestCorrelation(internalHmacSecret, signature, requestId),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body,
      });
    } catch {
      throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'Payment request outcome is unknown');
    }
    let result;
    try { result = await response.json(); } catch {
      throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'Payment response is invalid');
    }
    if (![200, 202].includes(response.status)) {
      throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'Payment request outcome is unknown');
    }
    return { status: response.status, result };
  }

  return Object.freeze({
    async reserve({ bookingId, intentId }) {
      const { status, result } = await send('/internal/v1/payments/cancellation-reservations',
        SERVICE_SCOPES.cancellationReserve, { bookingId, intentId });
      const parsed = (status === 200 ? reserved : pendingReservation).safeParse(result);
      if (!parsed.success || parsed.data.bookingId !== bookingId || parsed.data.intentId !== intentId) {
        throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'Payment reservation response is invalid');
      }
      return parsed.data;
    },
    async refund({ bookingId, intentId, paymentId, amountVnd, reservationVersion }) {
      const { status, result } = await send('/internal/v1/payments/cancellation-refunds', SERVICE_SCOPES.refund,
        { bookingId, intentId, paymentId, amountVnd, reservationVersion }, `refund:${paymentId}`);
      const parsed = (status === 200 ? refunded : pendingRefund).safeParse(result);
      if (!parsed.success || parsed.data.bookingId !== bookingId || parsed.data.intentId !== intentId
        || parsed.data.paymentId !== paymentId || parsed.data.reservationVersion !== reservationVersion
        || (parsed.data.status === 'refunded' && parsed.data.amountVnd !== amountVnd)) {
        throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'Payment refund response is invalid');
      }
      return parsed.data;
    },
  });
}
