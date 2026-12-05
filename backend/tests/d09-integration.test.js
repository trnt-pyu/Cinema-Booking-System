import { describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import {
  captureRouterErrors,
  createSecurityLogger,
  outboundRequestIdHeaders,
  requestLogging,
} from '../src/config/security-logger.js';
import { createRateLimiter, trustedOrigin } from '../src/middleware/api-hardening.js';
import { loadProxyPolicy } from '../src/middleware/proxy-policy.js';
import { normalizePath } from '../src/utils/normalize-path.js';

const origin = 'http://localhost:5173';

function loggedApp(options = {}) {
  const lines = [];
  const logger = createSecurityLogger(new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  }));
  return { app: createApp({ logger, ...options }), lines };
}

describe('D-09 integrated HTTP hardening', () => {
  it('fails closed for invalid production origin and public Auth policy', () => {
    expect(() => trustedOrigin({ NODE_ENV: 'production' })).toThrow();
    expect(() => trustedOrigin({
      NODE_ENV: 'production',
      FRONTEND_ORIGIN: 'http://cinema.example',
    })).toThrow();
    expect(() => loadProxyPolicy({
      NODE_ENV: 'production',
      D09_PUBLIC_AUTH_ENABLED: 'true',
    })).toThrow();
    expect(loadProxyPolicy({ NODE_ENV: 'production' }).publicAuth).toBe(false);
  });

  it('blocks public Auth before JSON parsing when production is gated', async () => {
    const app = createApp({
      proxyEnv: {
        NODE_ENV: 'production',
        FRONTEND_ORIGIN: 'https://cinema.example',
      },
    });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{');
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('enforces endpoint limits without trusting forged forwarding headers', async () => {
    let now = 1000;
    const { app } = loggedApp({
      securityOptions: {
        login: { limit: 2, windowMs: 1000, now: () => now },
      },
    });
    const login = (forwardedFor) => request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set('X-Forwarded-For', forwardedFor)
      .send({});
    expect((await login('192.0.2.1')).status).toBe(400);
    expect((await login('192.0.2.2')).status).toBe(400);
    const limited = await login('192.0.2.3');
    expect(limited.status).toBe(429);
    expect(limited.headers['cache-control']).toBe('no-store');
    expect(limited.headers['retry-after']).toBe('1');
    now += 1000;
    expect((await login('192.0.2.4')).status).toBe(400);
  });

  it('returns 503 instead of evicting counters when limiter capacity is full', () => {
    const middleware = createRateLimiter({
      limit: 1,
      windowMs: 1000,
      maxKeys: 1,
      now: () => 1,
    });
    const call = (ip) => {
      let status = 200;
      const res = {
        set() {},
        status(value) {
          status = value;
          return this;
        },
        json() {},
      };
      middleware({ ip, method: 'GET' }, res, () => {});
      return status;
    };
    expect(call('one')).toBe(200);
    expect(call('two')).toBe(503);
    expect(call('one')).toBe(429);
  });

  it('logs generated request IDs and static route templates without secrets', async () => {
    const { app, lines } = loggedApp();
    app.locals.authService = {
      login: async () => {
        throw new Error('private-db-canary');
      },
    };
    const response = await request(app)
      .post('/api/v1/auth/login?token=query-canary')
      .set('Origin', origin)
      .set('X-Request-Id', 'forged-canary')
      .set('Cookie', 'cinema_refresh=cookie-canary')
      .send({ email: 'private@example.test', password: 'Password1' });
    expect(response.status).toBe(500);
    const output = lines.join('');
    expect(output).not.toContain('private-db-canary');
    expect(output).not.toContain('query-canary');
    expect(output).not.toContain('forged-canary');
    expect(output).not.toContain('cookie-canary');
    expect(output).toContain(`"reqId":"${response.headers['x-request-id']}"`);
    expect(output).toContain('"route":"/api/v1/auth/login"');
  });

  it('preserves static internal templates and creates outbound correlation IDs', async () => {
    const lines = [];
    const logger = createSecurityLogger(new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    }));
    const app = express();
    const router = express.Router();
    app.use(requestLogging(logger));
    router.get('/bookings/:id/payment-result', (req, res) => {
      res.json(outboundRequestIdHeaders(req));
    });
    app.use('/internal/v1', captureRouterErrors(router, '/internal/v1'));
    const response = await request(app)
      .get('/internal/v1/bookings/private-id/payment-result')
      .set('X-Request-Id', 'forged-canary');
    expect(response.body['X-Request-Id']).toBe(response.headers['x-request-id']);
    expect(response.body['X-Request-Id']).not.toBe('forged-canary');
    expect(lines.join('')).toContain(
      '"route":"/internal/v1/bookings/:id/payment-result"',
    );
    expect(lines.join('')).not.toContain('private-id');
    expect(normalizePath('/TICKETS/LOOKUP/VERIFY///'))
      .toBe('/tickets/lookup/verify');
  });
});
