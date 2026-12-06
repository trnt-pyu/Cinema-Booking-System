import { SERVICE_SCOPES, SERVICE_TOKEN_HEADER } from './service-token.js';

// Transport adapter only: C-10 retains ownership of cancellation, provider outcomes,
// persistence, retries and reconciliation. Never generate a different idempotency key.
export function createPaymentRefundClient({ baseUrl, internalApiKey, serviceIdentity,
  fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim() || typeof internalApiKey !== 'string' || !internalApiKey.trim()
    || typeof serviceIdentity?.issue !== 'function' || typeof fetchImpl !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new Error('Payment refund transport configuration is invalid');
  }
  let url;
  try { url = new URL(baseUrl); } catch { throw new Error('Payment refund transport URL is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Payment refund transport URL is invalid');
  }
  return Object.freeze({
    async requestRefund(payload, idempotencyKey) {
      if (typeof payload?.paymentId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(payload.paymentId)
        || idempotencyKey !== `refund:${payload.paymentId}`) throw new Error('Invalid refund idempotency key');
      return fetchImpl(new URL('/internal/v1/payments/refund', url).href, {
        method: 'POST', redirect: 'error', signal: globalThis.AbortSignal.timeout(timeoutMs),
        headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': internalApiKey,
          [SERVICE_TOKEN_HEADER]: serviceIdentity.issue(SERVICE_SCOPES.refund), 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload),
      });
    },
  });
}
