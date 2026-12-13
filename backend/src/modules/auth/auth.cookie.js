import cookieParser from 'cookie-parser';

const COOKIE_NAME = 'cinema_refresh';
const COOKIE_PATH = '/api/v1/auth';
const COOKIE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function frontendOrigin() {
  try {
    const value = process.env.FRONTEND_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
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
  return { httpOnly: true, secure: frontendOrigin()?.startsWith('https://') ?? false, sameSite: 'strict', path: COOKIE_PATH };
}

export function setRefreshCookie(res, token) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: COOKIE_AGE_MS });
}

export function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

// Mounted on the auth router; unsigned only (no secret), so a `j:` JSON cookie is never trusted as a token.
export const parseCookies = cookieParser();

// cookie-parser keeps the FIRST duplicate and leaves a malformed %-sequence undecoded, and a refresh token must be neither:
// the raw header is checked for exactly one cinema_refresh pair and a decodable value, then the parsed value is used.
export function readRefreshCookie(req) {
  const pairs = (req.headers.cookie || '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (pairs.length !== 1) return undefined;
  try { decodeURIComponent(pairs[0].slice(COOKIE_NAME.length + 1)); } catch { return undefined; }
  if (!req.cookies) parseCookies(req, undefined, () => {}); // callers outside the router still go through cookie-parser
  const value = req.cookies?.[COOKIE_NAME];
  return typeof value === 'string' ? value : undefined;
}
