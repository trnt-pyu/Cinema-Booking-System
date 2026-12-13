import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

// #158: per-account check-in quota (Role D design). Keyed on the authenticated userId, after auth and before the handler.
const path = '/api/v1/tickets/check-in';
const staffA = '11111111-1111-4111-8111-aaaaaaaaaaaa';
const staffB = '11111111-1111-4111-8111-bbbbbbbbbbbb';
function appWith(checkin, checkinIngress) {
  const app = createApp({ database: createAuthDatabase(), securityOptions: { checkin, checkinIngress } });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  return app;
}
// An empty body is a 400 from the handler's own validation: the request got past the limiter without touching any ticket.
const scan = (app, token, headers = {}) => request(app).post(path).set('Authorization', token).set(headers).send({});

describe('check-in per-account quota', () => {
  it('blocks the account after its quota with 429 + Retry-After + no-store, and the next window opens again', async () => {
    let time = 1_000_000;
    const app = appWith({ limit: 3, windowMs: 60_000, now: () => time });
    const token = bearer({ role: 'staff', userId: staffA });
    for (let i = 0; i < 3; i += 1) expect((await scan(app, token)).status).toBe(400);
    const blocked = await scan(app, token);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(blocked.headers['cache-control']).toBe('no-store');
    time += 60_001;
    expect((await scan(app, token)).status).toBe(400);
  });

  it('is per account: changing IP or spoofing X-Forwarded-For does not reset it, and another account on the same IP is unaffected', async () => {
    const app = appWith({ limit: 2, windowMs: 60_000 });
    const a = bearer({ role: 'staff', userId: staffA });
    expect((await scan(app, a, { 'X-Forwarded-For': '203.0.113.1' })).status).toBe(400);
    expect((await scan(app, a, { 'X-Forwarded-For': '203.0.113.2', Forwarded: 'for=198.51.100.7' })).status).toBe(400);
    expect((await scan(app, a, { 'X-Forwarded-For': '203.0.113.3' })).status).toBe(429);
    expect((await scan(app, bearer({ role: 'manager', userId: staffB }))).status).toBe(400);
  });

  it('does not spend the quota on 401/403 and never opens a quota for anonymous callers', async () => {
    const app = appWith({ limit: 1, windowMs: 60_000 });
    for (let i = 0; i < 3; i += 1) {
      expect((await request(app).post(path).send({})).status).toBe(401);
      expect((await scan(app, bearer({ role: 'customer', userId: staffA }))).status).toBe(403);
      expect((await scan(app, bearer({ role: 'admin', userId: staffA }))).status).toBe(403);
    }
    expect((await scan(app, bearer({ role: 'staff', userId: staffA }))).status).toBe(400);
    expect((await scan(app, bearer({ role: 'staff', userId: staffA }))).status).toBe(429);
  });

  it('only limits check-in itself: the attendee and showtime lists keep their own routes', async () => {
    const app = appWith({ limit: 1, windowMs: 60_000 });
    const token = bearer({ role: 'staff', userId: staffA });
    await scan(app, token);
    expect((await scan(app, token)).status).toBe(429);
    expect((await request(app).get('/api/v1/check-in/showtimes').set('Authorization', token)).status).not.toBe(429);
  });

  it('is bounded: when the account store is full a new account is shed with 503, an active one stays counted', async () => {
    const app = appWith({ limit: 5, windowMs: 60_000, maxKeys: 1 });
    expect((await scan(app, bearer({ role: 'staff', userId: staffA }))).status).toBe(400);
    expect((await scan(app, bearer({ role: 'staff', userId: staffB }))).status).toBe(503);
    expect((await scan(app, bearer({ role: 'staff', userId: staffA }))).status).toBe(400);
  });
});

describe('protected ticket route ingress', () => {
  it('limits requests before authentication across all three protected routes without touching lookup', async () => {
    const app = appWith({}, { limit: 2, windowMs: 60_000 });
    expect((await request(app).post(path).send({})).status).toBe(401);
    expect((await request(app).get('/api/v1/check-in/showtimes')).status).toBe(401);
    const blocked = await request(app).get('/api/v1/showtimes/11111111-1111-4111-8111-111111111111/attendees');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect((await request(app).get('/api/v1/tickets/lookup')).status).toBe(410);
  });
});
