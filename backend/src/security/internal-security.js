import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const digest = value => createHash('sha256').update(value).digest();
const usableKey = value => typeof value === 'string' && Buffer.byteLength(value) >= 32 && !/[\r\n,]/.test(value);
// API keys are provisioned service credentials, not stored user password hashes.
// Compare UTF-8 bytes in a buffer of the configured key's length. Always perform
// the native comparison for string inputs, and separately require exact byte length
// so a truncated prefix or a zero-padded shorter value cannot authenticate.
function matchesApiKey(supplied, expected) {
  const bytes = Buffer.from(supplied, 'utf8');
  const candidate = Buffer.alloc(expected.length);
  bytes.copy(candidate);
  const equal = timingSafeEqual(candidate, expected);
  return equal && bytes.length === expected.length;
}
export function requireInternalApiKey(secret = process.env.INTERNAL_API_KEY) {
  const expected = usableKey(secret) ? Buffer.from(secret, 'utf8') : null;
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!expected) return res.status(503).json({ error: { code: 'INTERNAL_AUTH_UNAVAILABLE', message: 'Internal authentication unavailable', details: null } });
    const supplied = req.get('X-Internal-Api-Key');
    if (typeof supplied !== 'string' || !matchesApiKey(supplied, expected)) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid internal credentials', details: null } });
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
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) || typeof path !== 'string' || !/^\/internal\/v1\/[A-Za-z0-9/_-]+$/.test(path) || !Buffer.isBuffer(rawBody) || rawBody.length > 100 * 1024 || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) throwInvalidSignature();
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
