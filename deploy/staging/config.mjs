// No secret is accepted as a build argument or embedded in the frontend.
export function loadConfig(env = process.env) {
  const local = env.STAGING_LOCAL === 'true';
  const mode = env.STAGING_MODE || 'preview';
  if (mode !== 'preview') throw new Error('Only preview is supported by D-08 initial staging');
  if (local && env.RENDER === 'true') throw new Error('Local mode is not permitted on Render');
  if (env.NODE_ENV !== 'production') throw new Error('NODE_ENV must be production');
  let db;
  try { db = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL missing or invalid'); }
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || !db.hostname || !db.username || !db.password || db.pathname !== '/cinema_staging') {
    throw new Error('DATABASE_URL must target the dedicated cinema_staging database');
  }
  if (local && db.hostname !== 'db') throw new Error('Local staging DB must use Compose host db');
  const keys = ['AUTH_JWT_SECRET', 'AUTH_VERIFICATION_PEPPER', 'TICKET_LOOKUP_SECRET'];
  const values = keys.map(key => {
    const value = env[key] || '';
    if (Buffer.byteLength(value) < 32 || /replace|placeholder|change.me|example/i.test(value)) throw new Error(`${key} must be a separate random secret (32+ bytes)`);
    return value;
  });
  if (new Set(values).size !== values.length) throw new Error('Use different secrets for JWT, verification and ticket lookup');
  const rawOrigin = env.FRONTEND_ORIGIN || env.RENDER_EXTERNAL_URL || '';
  let origin;
  try { origin = new URL(rawOrigin); } catch { throw new Error('FRONTEND_ORIGIN or RENDER_EXTERNAL_URL required'); }
  if (origin.origin !== rawOrigin || origin.username || origin.password || (local ? !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)) : origin.protocol !== 'https:')) {
    throw new Error('Use an exact origin without trailing slash (HTTPS on cloud)');
  }
  if (env.STAGING_SEED_DEMO && !['true', 'false'].includes(env.STAGING_SEED_DEMO)) throw new Error('STAGING_SEED_DEMO must be true or false');
  const migrationMode = env.STAGING_MIGRATION_MODE || 'auto';
  if (!['auto', 'verify'].includes(migrationMode)) throw new Error('STAGING_MIGRATION_MODE must be auto or verify');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  return { local, mode, migrationMode, origin: origin.origin, port, seed: env.STAGING_SEED_DEMO === 'true' };
}

export const isApi = path => /^\/api(?:\/|$)/i.test(path);
export const isInternal = path => /^\/internal(?:\/|$)/i.test(path);
// Allow only reviewed public reads until pending auth/ticket/security fixes are integrated.
const publicPaths = [
  /^\/api\/v1\/(health|ready|movies|movies\/search|cinemas|rooms|showtimes|prices)\/?$/,
  /^\/api\/v1\/(movies|cinemas|showtimes)\/[0-9a-f-]{36}\/?$/i,
  /^\/api\/v1\/cinemas\/[0-9a-f-]{36}\/rooms\/?$/i,
  /^\/api\/v1\/rooms\/[0-9a-f-]{36}\/seats\/?$/i,
];
export function previewAllowed(method, path) {
  return ['GET', 'HEAD'].includes(method) && publicPaths.some(pattern => pattern.test(path));
}
export function spaNavigation(method, path, acceptsHtml) {
  return ['GET', 'HEAD'].includes(method) && acceptsHtml && !isApi(path) && !isInternal(path) &&
    !/^\/(docs|assets|openapi\.json)(?:\/|$)/i.test(path) && !/\.[^/]+$/.test(path);
}
