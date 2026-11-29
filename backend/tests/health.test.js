import { afterEach, describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp({ database: { raw: async () => [{ '?column?': 1 }] } });

describe('Foundation API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('GET /api/v1/health returns 200', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'core-service' });
  });

  it('GET /api/v1/ready returns 200 when database replies', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
  });

  it('GET /api/v1/ready returns 503 without database', async () => {
    const res = await request(createApp()).get('/api/v1/ready');
    expect(res.status).toBe(503);
  });

  it('unimplemented endpoint returns explicit 501', async () => {
    const res = await request(app).post('/api/v1/bookings').send({});
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('NOT_IMPLEMENTED');
    expect(res.body.error.details).toBeNull();
  });

  it('mounts auth endpoints under the public auth prefix', async () => {
    const prefixed = await request(app).post('/api/v1/auth/register');
    expect(prefixed.status).toBe(400);
    expect(prefixed.body.error.code).toBe('VALIDATION_ERROR');

    const unprefixed = await request(app).post('/api/v1/register');
    expect(unprefixed.status).toBe(404);
    expect(unprefixed.body.error.code).toBe('RESOURCE_NOT_FOUND');
    expect(unprefixed.body.error.details).toBeNull();
  });

  it('returns 400/413 with Cache-Control: no-store for malformed or oversized JSON without logging raw body', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const malformed = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"password":"MALFORMED_BODY_CANARY"');
    expect(malformed.status).toBe(400);
    expect(malformed.headers['cache-control']).toBe('no-store');
    expect(malformed.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Dữ liệu JSON không hợp lệ.',
        details: null,
      },
    });

    const oversized = await request(app)
      .post('/api/v1/auth/login')
      .send({ value: `OVERSIZED_CANARY_${'x'.repeat(105000)}` });
    expect(oversized.status).toBe(413);
    expect(oversized.headers['cache-control']).toBe('no-store');
    expect(oversized.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Dữ liệu gửi lên quá lớn.',
        details: null,
      },
    });

    const logged = errorSpy.mock.calls.flat().map((arg) => JSON.stringify(arg)).join(' ');
    expect(logged).not.toContain('MALFORMED_BODY_CANARY');
    expect(logged).not.toContain('OVERSIZED_CANARY');
  });

  it('sanitizes unexpected errors in the global error handler and sets Cache-Control: no-store', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const testApp = createApp();
    testApp.locals.authService = {
      login: async () => {
        const err = new Error('SENSITIVE_DB_URL postgres://user:pass@host/db');
        err.body = { otp: 'SECRET_OTP_CANARY' };
        throw err;
      },
    };
    const res = await request(testApp)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'customer@example.com', password: 'Password1' });

    expect(res.status).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Lỗi máy chủ.',
        details: null,
      },
    });
    const logged = errorSpy.mock.calls.flat().map((arg) => (typeof arg === 'string' ? arg : `${arg?.message || ''} ${JSON.stringify(arg)}`)).join(' ');
    expect(logged).not.toContain('SENSITIVE_DB_URL');
    expect(logged).not.toContain('postgres://');
    expect(logged).not.toContain('SECRET_OTP_CANARY');
  });
});
