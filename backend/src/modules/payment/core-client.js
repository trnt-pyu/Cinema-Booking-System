import { SERVICE_SCOPES, SERVICE_TOKEN_HEADER } from '../../security/service-token.js';
import { PaymentServiceError } from './payment.service.js';
import { signInternalRequest } from './internal-signing.js';
import { randomUUID } from 'node:crypto';
import { outboundRequestIdHeaders, paymentLogger } from '../../config/security-logger.js';
import { isLocalRequestId, signRequestCorrelation } from '../../security/request-correlation.js';

export function createCorePaymentClient({
  baseUrl = process.env.CORE_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  internalSigningSecret = process.env.INTERNAL_HMAC_SECRET,
  serviceIdentity,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  logger = paymentLogger,
} = {}) {
  async function signedRequest(
    method,
    path,
    scope,
    eventId,
    payload,
    requestHeaders = outboundRequestIdHeaders(),
  ) {
    if (!baseUrl || !internalApiKey || !internalSigningSecret || !serviceIdentity) {
      throw new PaymentServiceError(
        'CORE_CONFIRMATION_UNAVAILABLE',
        'Core Service confirmation is not configured',
        503,
      );
    }
    const body = JSON.stringify(payload);
    const source = 'payment-service';
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = signInternalRequest({
      body,
      source,
      eventId,
      timestamp,
      method,
      path,
    }, internalSigningSecret);

    const suppliedId = requestHeaders?.['X-Request-Id'];
    const requestId = isLocalRequestId(suppliedId) ? suppliedId : randomUUID();
    const proof = signRequestCorrelation(internalSigningSecret, signature, requestId);
    // Only allowlisted metadata: never spread arbitrary headers or log signatures/body.
    logger.info({ event: 'payment_core_request', reqId: requestId, method }, 'signed Core request');
    let response;
    try {
      response = await fetchImpl(baseUrl.replace(/\/$/, '') + path, {
        method,
        redirect: 'error',
        signal: globalThis.AbortSignal.timeout(timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': internalApiKey,
          [SERVICE_TOKEN_HEADER]: serviceIdentity.issue(scope),
          'X-Internal-Source': source,
          'X-Internal-Event-Id': eventId,
          'X-Internal-Timestamp': timestamp,
          'X-Internal-Signature': signature,
          'X-Request-Id': requestId,
          'X-Internal-Request-Id-Proof': proof,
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
        result.error?.message || 'Core Service rejected the request',
        status,
        result.error?.details || null,
      );
    }
    return result;
  }

  return {
    async confirmPayment(paymentResult, options = {}) {
      const eventId = paymentResult.eventId;
      if (!eventId || eventId !== paymentResult.paymentId) {
        throw new PaymentServiceError(
          'CORE_EVENT_ID_INVALID',
          'Persisted Payment event identity is invalid',
          500,
        );
      }
      const path = '/internal/v1/bookings/' + paymentResult.bookingId + '/payment-result';
      return signedRequest(
        'PATCH',
        path,
        SERVICE_SCOPES.paymentResult,
        eventId,
        paymentResult,
        options.outboundHeaders,
      );
    },

    async checkBookingPaymentAccess(access, options = {}) {
      const path = '/internal/v1/bookings/' + access.bookingId + '/payment-access';
      return signedRequest(
        'POST',
        path,
        SERVICE_SCOPES.paymentAccess,
        randomUUID(),
        access,
        options.outboundHeaders,
      );
    },
  };
}
