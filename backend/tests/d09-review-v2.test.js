import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import { createSecurityLogger, safeErrorMetadata, requestLogging, captureRouterErrors } from '../src/config/security-logger.js';
const origin = 'http://localhost:5173';
const setup = (options = {}) => {
  const lines = [];
  const stream = new Writable({ write(chunk, _enc, done) { lines.push(String(chunk)); done(); } });
  return { app: createApp({ logger: createSecurityLogger(stream), ...options }), lines };
};
describe('D-09 reviewer regressions V2', () => {
  it('logs a full mounted route and only enumerated error metadata', async () => {
    const { app, lines } = setup();
    app.locals.authService = { login: async () => { const error = new TypeError('secret-canary'); error.code = '23505'; throw error; } };
    expect((await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email: 'qa@example.test', password: 'Password1' })).status).toBe(500);
    const entries = lines.flatMap(s => s.trim().split('\n').map(JSON.parse));
    expect(entries.find(e => e.event === 'http_request').route).toBe('/api/v1/auth/login');
    expect(entries.find(e => e.event === 'request_failed')).toMatchObject({ errorName: 'TypeError', errorCode: '23505' });
    expect(lines.join('').includes('secret-canary')).toBe(false);
    expect(safeErrorMetadata({ name: 'secret-canary', code: 'secret-canary' })).toEqual({ errorName: 'Error' });
  });
  it('returns 415 for unsupported charset and encoding', async () => {
    const { app } = setup();
    const charset = await request(app).post('/api/v1/auth/login').set('Origin', origin).set('Content-Type', 'application/json; charset=iso-8859-1').send('{}');
    expect(charset.status).toBe(415);
    const encoding = await request(app).post('/api/v1/auth/login').set('Origin', origin).set('Content-Type', 'application/json').set('Content-Encoding', 'unknown').send('{}');
    expect(encoding.status).toBe(415);
    expect(encoding.headers['cache-control']).toBe('no-store');
  });
  it('does not consume the exact login quota on an unmatched nested path', async () => {
    const { app } = setup({ securityOptions: { login: { limit: 1 } } });
    const post = p => request(app).post(p).set('Origin', origin).send({});
    expect((await post('/api/v1/auth/login/unmatched')).status).toBe(404);
    expect((await post('/api/v1/auth/login')).status).toBe(400);
    expect((await post('/api/v1/auth/login')).status).toBe(429);
  });
  it.each([['register','/api/v1/auth/register'],['verifyEmail','/api/v1/auth/verify-email'],['booking','/api/v1/bookings']])('dedicates a budget to %s', async (name, url) => {
    const { app } = setup({ securityOptions: { [name]: { limit: 1 } } });
    const post = () => request(app).post(url).set('Origin', origin).send({});
    expect((await post()).status).not.toBe(429);
    expect((await post()).status).toBe(429);
  });
  it('keeps production login closed but passes logout to existing Origin checks', async () => {
    const { app } = setup({ proxyEnv: { NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://cinema.example' } });
    expect((await request(app).post('/api/v1/auth/login').set('Origin', origin).send({})).status).toBe(503);
    expect((await request(app).post('/api/v1/auth/logout').set('Origin', 'https://foreign.example').send({})).status).toBe(403);
  });
});

it('keeps declared route templates for normal and failed parameterized requests without logging IDs', async () => {
  const lines = [];
  const stream = new Writable({ write(chunk, _enc, done) { lines.push(String(chunk)); done(); } });
  const app = express();
  const router = express.Router();
  app.use(requestLogging(createSecurityLogger(stream)));
  router.get('/movies/:id', async (req, res) => {
    if (req.query.fail) throw new Error('exception-canary');
    return res.sendStatus(204);
  });
  app.use('/api/v1', captureRouterErrors(router, '/api/v1'));
  app.use((_error, _req, res, _next) => res.sendStatus(500));
  expect((await request(app).get('/api/v1/movies/id-canary')).status).toBe(204);
  expect((await request(app).get('/api/v1/movies/id-canary?fail=query-canary')).status).toBe(500);
  const records = lines.flatMap(s => s.trim().split('\n').map(JSON.parse)).filter(e => e.event === 'http_request');
  expect(records.map(e => e.route)).toEqual(['/api/v1/movies/:id', '/api/v1/movies/:id']);
  for (const value of ['id-canary', 'query-canary', 'exception-canary']) expect(lines.join('').includes(value)).toBe(false);
});
