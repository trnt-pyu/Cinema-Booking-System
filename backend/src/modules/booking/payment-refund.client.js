import { createPaymentRefundClient as createRefundTransport } from '../../security/refund-client.js';

export class PaymentRefundError extends Error {
  constructor(code, message, { status = 503, definitive = false } = {}) {
    super(message);
    this.name = 'PaymentRefundError';
    this.code = code;
    this.status = status;
    this.definitive = definitive;
  }
}

export function createPaymentRefundClient({
  baseUrl = process.env.PAYMENT_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  serviceIdentity,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  let transport;
  try {
    transport = createRefundTransport({
      baseUrl,
      internalApiKey,
      serviceIdentity,
      fetchImpl,
      timeoutMs,
    });
  } catch {
    throw new PaymentRefundError(
      'CANCELLATION_UNAVAILABLE',
      'Payment refund transport is not configured',
    );
  }

  return {
    async refund({ paymentId, bookingId, amountVnd, idempotencyKey }) {
      let response;
      try {
        response = await transport.requestRefund(
          {
            paymentId,
            bookingId,
            amountVnd,
            reason: 'customer_cancellation',
          },
          idempotencyKey,
        );
      } catch {
        throw new PaymentRefundError(
          'REFUND_OUTCOME_UNKNOWN',
          'Payment refund outcome is unknown',
        );
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new PaymentRefundError(
          'REFUND_OUTCOME_UNKNOWN',
          'Payment refund response is invalid',
          { status: 502 },
        );
      }

      if (!response.ok) {
        const code = payload.error?.code;
        if (response.status === 422 && code === 'REFUND_FAILED') {
          throw new PaymentRefundError(
            'REFUND_FAILED',
            'Payment service definitively rejected the refund',
            { status: 422, definitive: true },
          );
        }
        throw new PaymentRefundError(
          code || 'REFUND_OUTCOME_UNKNOWN',
          'Payment refund outcome is unknown',
        );
      }

      if (payload.status === 'pending') {
        return { status: 'pending', refundId: payload.refundId || null };
      }
      if (
        payload.status === 'refunded'
        && payload.paymentId === paymentId
        && typeof payload.refundId === 'string'
        && typeof payload.refundedAt === 'string'
        && !Number.isNaN(Date.parse(payload.refundedAt))
      ) {
        return payload;
      }
      throw new PaymentRefundError(
        'REFUND_OUTCOME_UNKNOWN',
        'Payment refund response is incomplete',
        { status: 502 },
      );
    },
  };
}
