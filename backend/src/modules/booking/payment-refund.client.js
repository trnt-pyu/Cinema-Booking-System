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
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchImpl must be a function');
  }

  return {
    async refund({ paymentId, bookingId, amountVnd, idempotencyKey }) {
      if (!baseUrl || !internalApiKey) {
        throw new PaymentRefundError(
          'CANCELLATION_UNAVAILABLE',
          'Payment refund service is not configured',
        );
      }

      let response;
      try {
        response = await fetchImpl(
          `${baseUrl.replace(/\/$/, '')}/internal/v1/payments/refund`,
          {
            method: 'POST',
            signal: globalThis.AbortSignal.timeout(timeoutMs),
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Api-Key': internalApiKey,
              'Idempotency-Key': idempotencyKey,
            },
            body: JSON.stringify({
              paymentId,
              bookingId,
              amountVnd,
              reason: 'customer_cancellation',
            }),
          },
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
