import { normalizePath } from '../utils/normalize-path.js';

// One exact browser origin, matching Role A's cookie/CSRF contract.
export function trustedOrigin(env = process.env) {
  const value = env.FRONTEND_ORIGIN || (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid FRONTEND_ORIGIN'); }
  if (!['http:', 'https:'].includes(url.protocol) || value !== url.origin) throw new Error('Invalid FRONTEND_ORIGIN');
  if (env.NODE_ENV === 'production' && url.protocol !== 'https:' && !(env.STAGING_LOCAL === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Production FRONTEND_ORIGIN requires HTTPS');
  }
  return url.origin;
}

export function corsOptions(origin) {
  return { origin: (candidate, callback) => callback(null, candidate === origin), credentials: true, exposedHeaders: ['X-Request-Id', 'Retry-After'] };
}

function sendRateLimitError(res, status, { code, message }) {
  return res.status(status).json({ error: { code, message, details: null } });
}

// Bounded, per-process fixed window. No forwarded header trust, no per-email lockout.
// A shared store and verified proxy topology are required before unrestricted multi-instance cloud use.
// `key` defaults to the trusted-proxy client IP; a caller may key on something already authenticated (e.g. the account).
const clientKey = (req) => req.ip || req.socket?.remoteAddress || 'unknown';
export function createRateLimiter({ limit, windowMs, maxKeys = 10000, now = Date.now, handler = sendRateLimitError, key: keyOf = clientKey } = {}) {
  if (![limit, windowMs, maxKeys].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('Invalid rate limit config');
  const buckets = new Map();
  let lastSweep = -Infinity;
  return (req, res, next) => {
    if (req.method === 'OPTIONS') return next();
    const time = now();
    if (time - lastSweep >= Math.min(windowMs, 1000)) {
      for (const [key, bucket] of buckets) if (bucket.until <= time) buckets.delete(key);
      lastSweep = time;
    }
    const key = keyOf(req);
    let bucket = buckets.get(key);
    if (bucket && bucket.until <= time) { buckets.delete(key); bucket = undefined; }
    if (!bucket && buckets.size < maxKeys) { bucket = { count: 0, until: time + windowMs }; buckets.set(key, bucket); }
    // Saturation is emergency capacity shedding, not a per-IP quota violation.
    // Do not evict active counters: rotating keys must not reset a blocked IP.
    if (!bucket) {
      res.set('Retry-After', '1');
      res.set('Cache-Control', 'no-store');
      return handler(res, 503, { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời quá tải.' });
    }
    if (bucket.count >= limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.until - time) / 1000))));
      res.set('Cache-Control', 'no-store');
      return handler(res, 429, { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.' });
    }
    bucket.count += 1;
    return next();
  };
}

export function coreApiLimiter(options = {}) {
  const limit = createRateLimiter({ limit: 600, windowMs: 60000, ...options });
  const excluded = new Set(['/health', '/ready', '/tickets/lookup/request', '/tickets/lookup/verify']);
  return (req, res, next) => excluded.has(normalizePath(req.path)) ? next() : limit(req, res, next);
}
