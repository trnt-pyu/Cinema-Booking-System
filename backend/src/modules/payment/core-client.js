import { setTimeout as delay } from 'node:timers/promises';
import { AbortSignal as NodeAbortSignal } from 'node:events';
import { PaymentServiceError } from './payment.service.js';

export function createCorePaymentClient({
  baseUrl = process.env.CORE_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  return {
    async confirmPayment(paymentResult) {
      if (!baseUrl || !internalApiKey) {
        throw new PaymentServiceError(
          'CORE_CONFIRMATION_UNAVAILABLE',
          'Core Service confirmation is not configured',
          503,
        );
      }

      let response;
      try {
        response = await fetchImpl(
          `${baseUrl.replace(/\/$/, '')}/internal/v1/bookings/${paymentResult.bookingId}/payment-result`,
          {
            method: 'PATCH',
            signal: NodeAbortSignal.timeout(timeoutMs),
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Api-Key': internalApiKey,
            },
            body: JSON.stringify(paymentResult),
          },
        );
      } catch {
        throw new PaymentServiceError(
          'CORE_CONFIRMATION_UNAVAILABLE',
          'Core Service could not be reached',
          503,
        );
      }

      let result;
      try {
        result = await response.json();
      } catch {
        throw new PaymentServiceError(
          'CORE_RESPONSE_INVALID',
          'Core Service returned an invalid response',
          502,
        );
      }

      if (!response.ok) {
        const status = response.status >= 500 ? 503 : response.status;
        throw new PaymentServiceError(
          result.error?.code || 'CORE_CONFIRMATION_REJECTED',
          result.error?.message || 'Core Service rejected payment confirmation',
          status,
        );
      }
      return result;
    },
  };
}
