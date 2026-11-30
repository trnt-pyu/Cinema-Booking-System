import { PaymentServiceError } from './payment.service.js';
import { signInternalRequest } from './internal-signing.js';

export function createCorePaymentClient({
  baseUrl = process.env.CORE_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  internalSigningSecret = process.env.INTERNAL_HMAC_SECRET,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  return {
    async confirmPayment(paymentResult) {
      if (!baseUrl || !internalApiKey || !internalSigningSecret) {
        throw new PaymentServiceError(
          'CORE_CONFIRMATION_UNAVAILABLE',
          'Core Service confirmation is not configured',
          503,
        );
      }

      const body = JSON.stringify(paymentResult);
      const source = 'payment-service';
      const eventId = paymentResult.eventId;
      if (!eventId || eventId !== paymentResult.paymentId) {
        throw new PaymentServiceError(
          'CORE_EVENT_ID_INVALID',
          'Persisted Payment event identity is invalid',
          500,
        );
      }
      const path = '/internal/v1/bookings/' + paymentResult.bookingId + '/payment-result';
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = signInternalRequest({
        body,
        source,
        eventId,
        timestamp,
        method: 'PATCH',
        path,
      }, internalSigningSecret);

      let response;
      try {
        response = await fetchImpl(baseUrl.replace(/\/$/, '') + path, {
          method: 'PATCH',
          signal: globalThis.AbortSignal.timeout(timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Api-Key': internalApiKey,
            'X-Internal-Source': source,
            'X-Internal-Event-Id': eventId,
            'X-Internal-Timestamp': timestamp,
            'X-Internal-Signature': signature,
          },
          body,
        });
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
