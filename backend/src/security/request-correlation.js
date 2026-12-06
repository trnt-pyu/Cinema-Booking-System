import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hex = /^[a-f0-9]{64}$/;
export const isLocalRequestId = value => typeof value === 'string' && uuid.test(value);

// Separate, optional metadata proof; never changes the business HMAC envelope or receipt fingerprint.
// Binding to the existing envelope signature prevents substitution across signed requests.
export function signRequestCorrelation(secret, signature, requestId) {
  if (!isLocalRequestId(requestId) || typeof signature !== 'string' || !hex.test(signature)
    || typeof secret !== 'string' || Buffer.byteLength(secret) < 32) return null;
  return createHmac('sha256', secret)
    .update(JSON.stringify(['cinema-request-correlation-v1', signature, requestId]))
    .digest('hex');
}

export function verifyRequestCorrelation(secret, signature, requestId, proof) {
  if (typeof proof !== 'string' || !hex.test(proof)) return null;
  const expected = signRequestCorrelation(secret, signature, requestId);
  return expected && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(proof, 'hex'))
    ? requestId : null;
}
