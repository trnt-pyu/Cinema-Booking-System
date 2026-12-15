import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authTestDatabase, bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

// A-16 (#158): one table of every Core route and the roles that may reach it, checked against the real middleware.
// Only the guard is under test. Handlers run against a database that knows nothing but accounts, so any answer other
// than 401 / FORBIDDEN_ROLE means the guard let the request through. Service-to-service routes (/internal/v1, Payment,
// Notification) have their own suites and are listed in EXCLUDED below.
const ROLES = ['customer', 'staff', 'manager', 'admin'];
const CINEMA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// access: 'public' | 'guest-or-customer' (no token, or a Customer token; other roles are refused by the handler with
// FORBIDDEN_ROLE and a bad token never downgrades to Guest) | 'any' (every signed-in role) | list of allowed roles.
const MATRIX = [
  ['GET', '/health', 'public'], ['GET', '/ready', 'public'],
  ['POST', '/auth/register', 'public'], ['POST', '/auth/login', 'public'], ['POST', '/auth/verify-email', 'public'],
  ['POST', '/auth/refresh', 'public'], ['POST', '/auth/logout', 'public'],
  ['POST', '/auth/forgot-password', 'public'], ['POST', '/auth/reset-password', 'public'],
  ['GET', '/users/me', 'any'],
  ['PATCH', '/users/me', 'any'],
  ['GET', '/admin/users', ['admin']], ['POST', '/admin/users', ['admin']],
  ['PUT', `/admin/users/${ID}`, ['admin']], ['PATCH', `/admin/users/${ID}`, ['admin']],
  ['POST', `/admin/users/${ID}/resend-verification`, ['admin']],
  ['GET', '/cinemas', 'public'], ['GET', `/cinemas/${ID}`, 'public'], ['GET', `/cinemas/${ID}/rooms`, 'public'],
  ['GET', '/rooms', 'public'], ['GET', `/rooms/${ID}/seats`, 'public'],
  ['POST', '/cinemas', ['admin']], ['PATCH', `/cinemas/${ID}`, ['admin']], ['DELETE', `/cinemas/${ID}`, ['admin']],
  ['POST', `/cinemas/${ID}/rooms`, ['admin']], ['PATCH', `/rooms/${ID}`, ['admin']], ['DELETE', `/rooms/${ID}`, ['admin']],
  ['PUT', `/rooms/${ID}/seats`, ['admin']], ['POST', `/rooms/${ID}/seats`, ['admin']],
  ['GET', '/movies', 'public'], ['GET', '/movies/search', 'public'], ['GET', `/movies/${ID}`, 'public'],
  ['POST', '/movies', ['admin']], ['PATCH', `/movies/${ID}`, ['admin']], ['DELETE', `/movies/${ID}`, ['admin']],
  ['GET', '/showtimes', 'public'], ['GET', `/showtimes/${ID}`, 'public'], ['GET', '/prices', 'public'],
  ['GET', '/admin/showtimes', ['admin', 'manager']],
  ['POST', '/showtimes', ['admin', 'manager']], ['PATCH', `/showtimes/${ID}/status`, ['admin', 'manager']],
  ['PATCH', `/showtimes/${ID}`, ['admin', 'manager']],
  ['POST', '/prices', ['admin', 'manager']], ['PATCH', `/prices/${ID}`, ['admin', 'manager']],
  ['GET', `/showtimes/${ID}/seats`, 'public'], ['GET', '/products', 'public'],
  ['POST', '/bookings', 'guest-or-customer'], ['DELETE', `/bookings/${ID}/hold`, 'guest-or-customer'], ['POST', `/bookings/${ID}/cancel`, 'guest-or-customer'],
  ['GET', '/bookings/me', ['customer']], ['GET', '/bookings/REF123', ['customer']],
  ['GET', '/admin/bookings', ['admin', 'manager']],
  ['GET', '/admin/products', ['admin']], ['POST', '/admin/products', ['admin']],
  ['PATCH', `/admin/products/${ID}`, ['admin']], ['DELETE', `/admin/products/${ID}`, ['admin']],
  ['GET', '/reports/revenue', ['admin', 'manager']], ['GET', '/reports/occupancy', ['admin', 'manager']],
  ['POST', '/tickets/lookup/request', 'public'], ['POST', '/tickets/lookup/verify', 'public'], ['GET', '/tickets/lookup', 'public'],
  ['POST', '/tickets/check-in', ['staff', 'manager']], ['GET', `/showtimes/${ID}/attendees`, ['staff', 'manager']],
  ['GET', '/check-in/showtimes', ['staff', 'manager']],
];

const EXCLUDED = new Set([
  // Payment Service app (own Express app, JWT or Guest token checked statelessly): payment.routes.test.js, payment.refund.*.
  'POST /payments/process', 'GET /payments/:id', 'POST /payments/refund', 'POST /payments/booking-history',
  // Core internal HMAC service routes under /internal/v1: payment-confirmation*.test.js, d12-service-auth*.test.js.
  'PATCH /bookings/:id/payment-result', 'POST /bookings/:id/payment-access',
  // Mounted at the site root with its own CSP, public by design: share.*.test.js.
  'GET /share/movies/:id',
]);

function buildApp() {
  const app = createApp({ database: authTestDatabase() });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  return app;
}
const token = (role) => bearer({ role, cinemaId: ['staff', 'manager'].includes(role) ? CINEMA : null });
const send = (app, method, route, auth) => {
  const call = request(app)[method.toLowerCase()](`/api/v1${route}`);
  return auth ? call.set('Authorization', auth) : call;
};
const denied = (res) => res.status === 403 && res.body?.error?.code === 'FORBIDDEN_ROLE';
const unauthorized = (res) => res.status === 401;

describe('A-16 route x role authorization matrix', () => {
  const app = buildApp();

  it.each(MATRIX)('%s %s: Guest', async (method, route, access) => {
    const res = await send(app, method, route, null);
    if (access === 'public' || access === 'guest-or-customer') {
      expect(unauthorized(res) || denied(res), `${method} ${route} should accept a Guest, got ${res.status}`).toBe(false);
    } else {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it.each(MATRIX.flatMap(([method, route, access]) => ROLES.map((role) => [method, route, access, role])))(
    '%s %s as %s',
    async (method, route, access, role) => {
      const res = await send(app, method, route, token(role));
      const allowed = access === 'public' || access === 'any' || (access === 'guest-or-customer' ? role === 'customer' : access.includes(role));
      if (allowed) {
        expect(unauthorized(res) || denied(res), `${role} should pass the guard on ${method} ${route}, got ${res.status}`).toBe(false);
      } else {
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
        expect(JSON.stringify(res.body)).not.toMatch(/stack|password|hash|token/i);
      }
    },
  );

  it.each(MATRIX.filter(([, , access]) => access === 'guest-or-customer'))(
    '%s %s: a bad token never downgrades to Guest',
    async (method, route) => {
      for (const header of ['Bearer not-a-jwt', 'Basic abc', 'Bearer']) {
        const res = await send(app, method, route, header);
        expect(res.status, header).toBe(401);
      }
    },
  );

  it('rejects a token whose role no longer matches the database (live role, not the claim)', async () => {
    const claim = bearer({ role: 'admin' });
    const userId = JSON.parse(Buffer.from(claim.split('.')[1], 'base64url')).userId;
    // Same id, but the database now says customer: the signed admin claim must not be honoured.
    const database = (table) => ({ where: () => ({ first: async () => (table === 'users' ? { id: userId, role: 'customer', authorization_version: 0, email_verified: true } : null) }) });
    const stale = createApp({ database });
    stale.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(stale).get('/api/v1/admin/users').set('Authorization', claim);
    expect(res.status).toBe(401);
  });

  it('lists every Core route declared in source, so the table cannot drift', () => {
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
    const files = [];
    (function walk(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/(routes?|app)\.js$/.test(entry.name) && !/payment-app|notification-app/.test(entry.name)) files.push(full);
      }
    })(root);
    const declared = new Set();
    const norm = (value) => value.replace(new RegExp(ID, 'g'), ':id').replace('REF123', ':id').replace(/:[A-Za-z]+/g, ':id');
    const pattern = /\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g;
    const routePattern = /\.route\(\s*['"`](\/[^'"`]*)['"`]\s*\)\s*\.(put|patch)/g;
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const inAuth = /modules[\\/]auth[\\/]auth\.routes\.js$/.test(file);
      for (const [, method, route] of source.matchAll(pattern)) {
        // app.js also registers limiters with app.post('/api/v1/...'); only health and ready are real routes there.
        if (file.endsWith('app.js') && !/^\/api\/v1\/(health|ready)$/.test(route)) continue;
        const clean = route.replace(/^\/api\/v1/, '');
        declared.add(`${method.toUpperCase()} ${inAuth ? `/auth${clean}` : clean}`);
      }
      for (const [, route, method] of source.matchAll(routePattern)) declared.add(`${method.toUpperCase()} ${route}`);
    }
    const known = new Set(MATRIX.map(([method, route]) => norm(`${method} ${route}`)));
    const excluded = new Set([...EXCLUDED].map(norm));
    const missing = [...declared].map(norm).filter((entry) => !known.has(entry) && !excluded.has(entry));
    expect(missing, `routes missing from the A-16 matrix: ${missing.join(', ')}`).toEqual([]);
  });
});
