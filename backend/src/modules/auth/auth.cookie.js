import cookieParser from 'cookie-parser';
import { trustedOrigin } from '../../middleware/api-hardening.js';

const COOKIE_NAME = 'cinema_refresh';
const COOKIE_PATH = '/api/v1/auth';
const COOKIE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// The one exact FRONTEND_ORIGIN policy (middleware/api-hardening.js, also used by CORS and startup). A value it rejects
// (missing in production, malformed, trailing slash, wildcard, HTTP in production) is "no trusted origin" here.
function frontendOrigin() {
  try { return trustedOrigin(process.env); } catch { return null; }
}

export function requireTrustedOrigin(req, res, next) {
  const trusted = frontendOrigin();
  if (process.env.NODE_ENV === 'production' && !trusted?.startsWith('https://')) {
    return res.status(503).json({ error: { code: 'AUTH_NOT_CONFIGURED', message: 'Authentication is not configured', details: null } });
  }
  if (!trusted || req.get('origin') !== trusted) {
    return res.status(403).json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Untrusted request origin', details: null } });
  }
  return next();
}

function cookieOptions() {
  const origin = frontendOrigin();
  return { httpOnly: true, secure: origin ? origin.startsWith('https://') : process.env.NODE_ENV === 'production', sameSite: 'strict', path: COOKIE_PATH };
}

export function setRefreshCookie(res, token) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: COOKIE_AGE_MS });
}

export function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

// Parse only the refresh credential after Origin validation, not every Auth request.
// Unsigned only (no cookie signing secret); a JSON cookie is never trusted as a token.
const parseCookies = cookieParser();

// cookie-parser keeps the FIRST duplicate and leaves a malformed %-sequence undecoded, and a refresh token must be neither:
// the raw header is checked for exactly one cinema_refresh pair and a decodable value, then the parsed value is used.
export function readRefreshCookie(req) {
  // Defense in depth: direct callers must not read cookie credentials without
  // the same exact Origin policy. Production never accepts a non-HTTPS origin.
  const trusted = frontendOrigin();
  if (!trusted || (process.env.NODE_ENV === 'production' && !trusted.startsWith('https://'))
    || req.headers.origin !== trusted) return undefined;
  const pairs = (req.headers.cookie || '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (pairs.length !== 1) return undefined;
  try { decodeURIComponent(pairs[0].slice(COOKIE_NAME.length + 1)); } catch { return undefined; }
  if (!req.cookies) parseCookies(req, undefined, () => {});
  const value = req.cookies?.[COOKIE_NAME];
  return typeof value === 'string' ? value : undefined;
}
