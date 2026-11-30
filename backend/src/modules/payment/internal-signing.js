import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';

const digest = (value) => createHash('sha256').update(value).digest();

export function signInternalRequest({
  body,
  eventId,
  timestamp,
  method,
  path,
  source = 'payment-service',
}, secret) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('INTERNAL_HMAC_SECRET must contain at least 32 bytes.');
  }
  if (
    typeof source !== 'string'
    || !/^[a-z][a-z0-9_-]{0,63}$/.test(source)
    || typeof eventId !== 'string'
    || !/^[A-Za-z0-9._:-]{1,128}$/.test(eventId)
    || typeof timestamp !== 'string'
    || !/^\d{10}$/.test(timestamp)
    || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)
    || typeof path !== 'string'
    || !/^\/internal\/v1\/[A-Za-z0-9/_-]+$/.test(path)
  ) {
    throw new TypeError('Invalid D-09 internal event envelope.');
  }
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  const bodyHash = digest(rawBody).toString('hex');
  const canonical = JSON.stringify([
    'cinema-internal-v1',
    source,
    eventId,
    timestamp,
    method,
    path,
    bodyHash,
  ]);
  return createHmac('sha256', secret).update(canonical).digest('hex');
}
