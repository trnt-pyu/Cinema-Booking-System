import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const digest = value => createHash('sha256').update(value).digest();
const usableKey = value => typeof value === 'string' && Buffer.byteLength(value) >= 32 && !/[\r\n,]/.test(value);
const safeEqual = (a, b) => {
  const expected = Buffer.from(b);
  const sameLength = Buffer.byteLength(a) === Buffer.byteLength(b);
  const supplied = sameLength ? Buffer.from(a) : Buffer.alloc(Buffer.byteLength(b));
  const equal = timingSafeEqual(supplied, expected);
  return sameLength && equal;
};
export function requireInternalApiKey(secret = process.env.INTERNAL_API_KEY) {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!usableKey(secret)) return res.status(503).json({ error: { code: 'INTERNAL_AUTH_UNAVAILABLE', message: 'Internal authentication unavailable', details: null } });
    const supplied = req.get('X-Internal-Api-Key');
    if (typeof supplied !== 'string' || !safeEqual(supplied, secret)) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid internal credentials', details: null } });
    return next();
  };
}

// Proposed internal envelope only; not a provider-specific webhook protocol.
// Sender and receiver must agree on exact raw bytes, path, source and seconds timestamp.
const verifiedEvents = new WeakSet();
export class InternalSecurityError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
const throwInvalidSignature = () => { throw new InternalSecurityError('INVALID_SIGNATURE', 401); };
export function verifySignedEvent({ secret, source, eventId, timestamp, signature, method, path, rawBody, now = Date.now() }) {
  if (!usableKey(secret)) throw new InternalSecurityError('INTERNAL_AUTH_UNAVAILABLE', 503);
  if (typeof source !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(source) || typeof eventId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(eventId) || typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp) || !Number.isFinite(now) || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) throwInvalidSignature();
  if (typeof method !== 'string' || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) || typeof path !== 'string' || !/^\/internal\/v1\/[A-Za-z0-9/_-]+$/.test(path) || !Buffer.isBuffer(rawBody) || Buffer.byteLength(rawBody) > 100 * 1024 || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) throwInvalidSignature();
  const bodyHash = digest(rawBody).toString('hex');
  const canonical = JSON.stringify(['cinema-internal-v1', source, eventId, timestamp, method, path, bodyHash]);
  const expected = createHmac('sha256', secret).update(canonical).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throwInvalidSignature();
  const fingerprint = digest(JSON.stringify([method, path, bodyHash])).toString('hex');
  const verified = Object.freeze({ source, eventId, fingerprint });
  verifiedEvents.add(verified);
  return verified;
}

// Database-only effects must execute in this same transaction. External network side effects
// require their own idempotency/reconciliation; never invoke a refund provider in this handler.
export async function consumeSignedEvent(db, event, handler) {
  if (!event || !verifiedEvents.has(event)) throwInvalidSignature();
  return db.transaction(async trx => {
    const [inserted] = await trx('internal_event_receipts').insert({ source: event.source, event_id: event.eventId, fingerprint: event.fingerprint }).onConflict(['source', 'event_id']).ignore().returning('event_id');
    if (!inserted) {
      const prior = await trx('internal_event_receipts').where({ source: event.source, event_id: event.eventId }).first('fingerprint');
      if (!prior || prior.fingerprint !== event.fingerprint) throw new InternalSecurityError('IDEMPOTENCY_CONFLICT', 409);
      return { duplicate: true };
    }
    const result = await handler(trx);
    return { duplicate: false, result };
  });
}
