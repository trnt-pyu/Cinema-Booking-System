import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import { createSecurityLogger, requestLogging, captureRouterErrors, outboundRequestIdHeaders } from '../src/config/security-logger.js';
import { normalizePath } from '../src/utils/normalize-path.js';
import { checkinNoStore, checkinShowtimesHandler } from '../src/modules/ticket/ticket.checkin.controller.js';
const records = lines => lines.flatMap(s => s.trim().split('\n').map(JSON.parse));
function logged() {
  const lines = [];
  const logger = createSecurityLogger(new Writable({ write(chunk, _encoding, done) { lines.push(String(chunk)); done(); } }));
  return { lines, logger };
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

describe('D-09 standards review V3', () => {
  it('uses explicit injected CORS configuration and rejects missing production origin', async () => {
    expect(() => createApp({ proxyEnv: { NODE_ENV: 'production' } })).toThrow('Invalid FRONTEND_ORIGIN');
    expect(() => createApp({ proxyEnv: { FRONTEND_ORIGIN: '*' } })).toThrow('Invalid FRONTEND_ORIGIN');
    const origin = 'https://injected.example.test';
    const app = createApp({ proxyEnv: { NODE_ENV: 'production', FRONTEND_ORIGIN: origin } });
    const ok = await request(app).get('/api/v1/health').set('Origin', origin);
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe(origin);
    expect((await request(app).get('/api/v1/health').set('Origin', 'https://foreign.example.test')).headers['access-control-allow-origin']).toBeUndefined();
    expect((await request(app).post('/api/v1/auth/login').set('Origin', origin).send({})).status).toBe(503);
  });
  it('normalizes only path case and trailing slashes without decoding', () => {
    expect(normalizePath('/TICKETS/LOOKUP/VERIFY///')).toBe('/tickets/lookup/verify');
    expect(normalizePath('/%6cogout/')).toBe('/%6cogout');
    expect(normalizePath('/a//b/')).toBe('/a//b');
    expect(normalizePath(undefined)).toBe('');
  });
  it('correlates actual SeatMap handler exceptions without exposing exception data', async () => {
    const { logger, lines } = logged();
    const app = createApp({ logger });
    app.set('seatMapService', { getByShowtimeId: async () => { throw new Error('seatmap-private-canary'); } });
    const response = await request(app).get('/api/v1/showtimes/11111111-1111-4111-8111-111111111111/seats');
    expect(response.status).toBe(500);
    expect(response.headers['cache-control']).toBe('no-store');
    const all = records(lines);
    expect(all.find(x => x.event === 'seat_map_unexpected_error')).toMatchObject({ reqId: response.headers['x-request-id'] });
    expect(all.find(x => x.event === 'http_request')).toMatchObject({ route: '/api/v1/showtimes/:id/seats', statusCode: 500 });
    expect(lines.join('')).not.toContain('seatmap-private-canary');
    expect(JSON.stringify(response.body)).not.toContain('seatmap-private-canary');
  });
  it('correlates actual Check-in controller exceptions in a handler-only fixture', async () => {
    const { logger, lines } = logged();
    const app = express();
    app.locals.db = { transaction: async () => { throw new Error('checkin-private-canary'); } };
    app.use(requestLogging(logger));
    app.get('/api/v1/check-in/showtimes', checkinNoStore, checkinShowtimesHandler);
    const response = await request(app).get('/api/v1/check-in/showtimes');
    expect(response.status).toBe(500);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(records(lines).find(x => x.event === 'CHECKIN_UNEXPECTED_ERROR')).toMatchObject({ reqId: response.headers['x-request-id'] });
    expect(lines.join('')).not.toContain('checkin-private-canary');
    expect(JSON.stringify(response.body)).not.toContain('checkin-private-canary');
  });
  it('preserves internal static route templates for success and errors without logging IDs', async () => {
    const { logger, lines } = logged();
    const app = express(); const router = express.Router();
    app.use(requestLogging(logger));
    router.get('/bookings/:id/payment-result', async (req, res) => {
      if (req.query.fail) throw new Error('private-internal-canary');
      return res.sendStatus(204);
    });
    app.use('/internal/v1', captureRouterErrors(router, '/internal/v1'));
    app.use((_error, _req, res, _next) => res.sendStatus(500));
    expect((await request(app).get('/internal/v1/bookings/id-canary/payment-result')).status).toBe(204);
    expect((await request(app).get('/internal/v1/bookings/id-canary/payment-result?fail=1')).status).toBe(500);
    expect(records(lines).filter(x => x.event === 'http_request').map(x => x.route)).toEqual(['/internal/v1/bookings/:id/payment-result', '/internal/v1/bookings/:id/payment-result']);
    expect(lines.join('')).not.toContain('id-canary');
    expect(lines.join('')).not.toContain('private-internal-canary');
    expect(() => captureRouterErrors(router, '/arbitrary')).toThrow();
  });
  it('propagates a locally generated request ID, not a forged inbound header', async () => {
    const { logger, lines } = logged(); const app = express();
    app.use(requestLogging(logger));
    app.get('/probe', (req, res) => res.json(outboundRequestIdHeaders(req)));
    const response = await request(app).get('/probe').set('X-Request-Id', 'forged-private-canary');
    expect(response.status).toBe(200);
    expect(response.body['X-Request-Id']).toMatch(uuid);
    expect(response.body['X-Request-Id']).toBe(response.headers['x-request-id']);
    expect(lines.join('')).not.toContain('forged-private-canary');
    expect(outboundRequestIdHeaders()['X-Request-Id']).toMatch(uuid);
  });
});
