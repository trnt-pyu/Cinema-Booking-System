const COOKIE_NAME = 'cinema_refresh';
const COOKIE_PATH = '/api/v1/auth';
const COOKIE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function frontendOrigin() {
  try {
    const url = new URL(process.env.FRONTEND_ORIGIN || 'http://localhost:5173');
    return ['https:', 'http:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

export function requireTrustedOrigin(req, res, next) {
  const trusted = frontendOrigin();
  const origin = req.get('origin');
  const referer = req.get('referer');
  let actual = origin;
  if (!actual && referer) {
    try { actual = new URL(referer).origin; } catch { actual = null; }
  }
  if (!trusted || actual !== trusted) {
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

export function readRefreshCookie(req) {
  const values = (req.headers.cookie || '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (values.length !== 1) return undefined;
  try { return decodeURIComponent(values[0].slice(COOKIE_NAME.length + 1)); } catch { return undefined; }
}
