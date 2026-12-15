import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import { createSecurityLogger } from '../src/config/security-logger.js';
import { createRateLimiter, trustedOrigin } from '../src/middleware/api-hardening.js';
import { requireInternalApiKey } from '../src/security/internal-security.js';

const origin = 'http://localhost:5173';
const secret = 'synthetic-api-key-01234567890123456789';
function setup(options = {}) {
  const lines = [];
  const stream = new Writable({ write(chunk, _enc, done) { lines.push(String(chunk)); done(); } });
  const app = createApp({ logger: createSecurityLogger(stream), ...options });
  return { app, lines };
}
describe('D-09 Core HTTP hardening', () => {
  it('never logs raw unexpected errors, returns a generic 500', async () => {
    const { app, lines } = setup();
    app.locals.authService = { login: async () => { throw new Error('ERROR_CANARY postgres://private'); } };
    const res = await request(app).post('/api/v1/auth/login?token=QUERY_CANARY').set('Origin', origin).set('Authorization', 'Bearer HEADER_CANARY').set('Cookie', 'cinema_refresh=COOKIE_CANARY').set('X-Internal-Api-Key', 'KEY_CANARY').set('X-Request-Id', 'ID_CANARY').send({ email: 'EMAIL_CANARY@example.test', password: 'PASSWORD_CANARY1' });
    expect(res.status).toBe(500);
    const logs = lines.join('');
    for (const canary of ['ERROR_CANARY','QUERY_CANARY','HEADER_CANARY','COOKIE_CANARY','KEY_CANARY','ID_CANARY','EMAIL_CANARY','PASSWORD_CANARY','postgres://private']) {
      expect(logs.includes(canary)).toBe(false);
      expect(JSON.stringify(res.body).includes(canary)).toBe(false);
    }
    const record = lines.flatMap(x => x.trim().split('\n').map(JSON.parse)).find(x => x.event === 'http_request');
    expect(record).toMatchObject({ method: 'POST', statusCode: 500, reqId: res.headers['x-request-id'] });
    expect(record.durationMs).toBeGreaterThanOrEqual(0);
  });
  it('does not log response cookies or access tokens on successful login', async () => {
    const { app, lines } = setup();
    app.locals.authService = { login: async () => ({ accessToken: 'ACCESS_CANARY', refreshToken: 'REFRESH_CANARY', expiresIn: 900, userId: '11111111-1111-4111-8111-111111111111' }) };
    const res = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: 'qa@example.test', password: 'Password1' });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toContain('REFRESH_CANARY');
    expect(lines.join('').includes('REFRESH_CANARY')).toBe(false);
    expect(lines.join('').includes('ACCESS_CANARY')).toBe(false);
  });
  it('sanitizes a caught Movie module error and leaves internal endpoints unmounted', async () => {
    const { app, lines } = setup();
    app.set('movieService', { listMovies: async () => { throw new Error('MOVIE_ERROR_CANARY'); } });
    const res = await request(app).get('/api/v1/movies');
    expect(res.status).toBe(500);
    expect(lines.join('').includes('MOVIE_ERROR_CANARY')).toBe(false);
    expect(JSON.stringify(res.body).includes('MOVIE_ERROR_CANARY')).toBe(false);
    expect((await request(app).post('/internal/v1/notifications/send-ticket')).status).toBe(404);
  });
  it('redacts explicitly forbidden structured fields', () => {
    const lines = [];
    const stream = new Writable({ write(chunk, _enc, done) { lines.push(String(chunk)); done(); } });
    createSecurityLogger(stream).info({ password: 'CANARY', body: { nested: 'CANARY' }, req: { headers: { authorization: 'CANARY' } }, res: { headers: { 'set-cookie': 'CANARY' } } }, 'redaction test');
    expect(lines.join('').includes('CANARY')).toBe(false);
  });
  it('allows only the trusted origin and preserves CSRF checks and Helmet', async () => {
    const { app } = setup();
    const trusted = await request(app).options('/api/v1/auth/login').set('Origin', origin).set('Access-Control-Request-Method', 'POST');
    expect(trusted.status).toBe(204);
    expect(trusted.headers['access-control-allow-origin']).toBe(origin);
    expect(trusted.headers['access-control-allow-credentials']).toBe('true');
    const foreign = await request(app).get('/api/v1/health').set('Origin', 'https://foreign.example');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    expect(foreign.headers['x-content-type-options']).toBe('nosniff');
    expect(foreign.headers['x-powered-by']).toBeUndefined();
    const csrf = await request(app).post('/api/v1/auth/login').set('Origin', 'https://foreign.example').send({});
    expect(csrf.status).toBe(403);
  });
  it('fails closed for missing, wildcard or insecure production origin', () => {
    expect(() => trustedOrigin({ NODE_ENV: 'production' })).toThrow();
    expect(() => trustedOrigin({ FRONTEND_ORIGIN: '*' })).toThrow();
    expect(() => trustedOrigin({ NODE_ENV: 'production', FRONTEND_ORIGIN: 'http://example.test' })).toThrow();
    expect(trustedOrigin({ NODE_ENV: 'production', STAGING_LOCAL: 'true', FRONTEND_ORIGIN: 'http://localhost:5580' })).toBe('http://localhost:5580');
  });
  it('returns 429 on login overflow despite forged X-Forwarded-For and resets after window', async () => {
    let now = 1000;
    const { app } = setup({ securityOptions: { login: { limit: 2, windowMs: 1000, now: () => now } } });
    const login = ip => request(app).post('/api/v1/auth/login').set('Origin', origin).set('X-Forwarded-For', ip).send({});
    expect((await login('192.0.2.1')).status).toBe(400);
    expect((await login('192.0.2.2')).status).toBe(400);
    const blocked = await login('192.0.2.3');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('1');
    expect(blocked.headers['cache-control']).toBe('no-store');
    now += 1000;
    expect((await login('192.0.2.4')).status).toBe(400);
  });
  it('limits general API but exempts health/readiness and leaves D-06 lookup to its own limiter', async () => {
    const { app } = setup({ securityOptions: { api: { limit: 1, windowMs: 60000 } } });
    app.set('ticketLookupService', { request: async () => ({ lookupId: 'synthetic', expiresInSeconds: 600 }), verify: async () => ({ tickets: [] }) });
    expect((await request(app).get('/api/v1/no-such-route')).status).toBe(404);
    expect((await request(app).get('/api/v1/no-such-route')).status).toBe(429);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    expect((await request(app).get('/api/v1/ready')).status).toBe(503);
    expect((await request(app).post('/api/v1/tickets/lookup/request').send({})).status).toBe(202);
    expect((await request(app).post('/api/v1/tickets/lookup/verify').send({})).status).toBe(200);
    expect((await request(app).options('/api/v1/movies').set('Origin', origin).set('Access-Control-Request-Method', 'GET')).status).toBe(204);
  });
  it('sanitizes malformed JSON and oversized requests', async () => {
    const { app, lines } = setup();
    const bad = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"password":"MALFORMED_CANARY"');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body).includes('MALFORMED_CANARY')).toBe(false);
    expect(lines.join('').includes('MALFORMED_CANARY')).toBe(false);
    const big = await request(app).post('/api/v1/auth/login').send({ value: 'x'.repeat(103000) });
    expect(big.status).toBe(413);
  });
  it('bounds limiter memory and recovers after expiry', async () => {
    let now = 0;
    const app=express();app.set('trust proxy',['loopback']);
    app.get('/fixture',createRateLimiter({limit:1,windowMs:1000,maxKeys:1,now:()=>now}),(_req,res)=>res.sendStatus(200));
    const call=ip=>request(app).get('/fixture').set('X-Forwarded-For',ip);
    expect((await call('192.0.2.1')).status).toBe(200);
    expect((await call('192.0.2.2')).status).toBe(503);
    expect((await call('192.0.2.1')).status).toBe(429);
    now=1000;expect((await call('192.0.2.2')).status).toBe(200);
  });
  it('internal API-key guard fails closed and rejects wrong key (test-only route)', async () => {
    const app = express();
    app.post('/fixture', requireInternalApiKey(secret), (_req, res) => res.sendStatus(204));
    app.post('/missing', requireInternalApiKey(''), (_req, res) => res.sendStatus(204));
    expect((await request(app).post('/fixture')).status).toBe(401);
    expect((await request(app).post('/fixture').set('X-Internal-Api-Key', 'wrong')).status).toBe(401);
    expect((await request(app).post('/fixture').set('X-Internal-Api-Key', `${secret.slice(0, -1)}x`)).status).toBe(401);
    expect((await request(app).post('/fixture').set('X-Internal-Api-Key', `${secret}x`)).status).toBe(401);
    expect((await request(app).post('/fixture').set('X-Internal-Api-Key', secret)).status).toBe(204);
    expect((await request(app).post('/missing')).status).toBe(503);
  });
  it('internal API key comparison rejects wrong lengths, prefixes and same-length changes without changing the response', async () => {
    const app = express();
    app.post('/fixture', requireInternalApiKey(secret), (_req, res) => res.sendStatus(204));
    const send = value => request(app).post('/fixture').set('X-Internal-Api-Key', value);
    const rejected = [
      secret.slice(0,-1), secret+'x', 'x'+secret, 'X'+secret.slice(1),
      secret.slice(0,-1)+'X', secret+','+secret,
    ];
    for (const value of rejected) {
      const res = await send(value);
      expect(res.status).toBe(401);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({error:{code:'UNAUTHORIZED',message:'Invalid internal credentials',details:null}});
    }
    expect((await send(secret)).status).toBe(204);
  });
  it('internal API key comparison preserves UTF-8 byte semantics and fails closed on non-string input or invalid configuration', () => {
    function call(configured, supplied) {
      let status = 200, nextCalled = false;
      const res = {set(){},status(n){status=n;return this;},json(){}};
      requireInternalApiKey(configured)({get:()=>supplied},res,()=>{nextCalled=true;});
      return {status,nextCalled};
    }
    const multibyte = 'é'.repeat(16);
    expect(call(multibyte,multibyte)).toEqual({status:200,nextCalled:true});
    expect(call(multibyte,'e'.repeat(32))).toEqual({status:401,nextCalled:false});
    expect(call(multibyte,multibyte+'\u0000')).toEqual({status:401,nextCalled:false});
    const padded = secret+'\u0000';
    expect(call(padded,secret)).toEqual({status:401,nextCalled:false});
    for (const value of [null,{},[secret]]) expect(call(secret,value)).toEqual({status:401,nextCalled:false});
    for (const value of ['', 'short', secret+',', secret+'\r\n', null]) expect(call(value,secret)).toEqual({status:503,nextCalled:false});
  });
});
