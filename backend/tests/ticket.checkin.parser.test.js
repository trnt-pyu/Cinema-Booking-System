import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

const qr = `ctk_v1_${'A'.repeat(43)}`;
const manual = `ctm_v1_${'b'.repeat(32)}`;
const malformed = `{"qrCode":"${qr}","ticketCode":"${manual}"} trailing`;
const checkin = '/api/v1/tickets/check-in';
const id = '11111111-1111-4111-8111-111111111111';

function testApp() {
  const database = vi.fn(() => { throw new Error('unexpected database access'); });
  database.transaction = vi.fn();
  database.raw = vi.fn();
  const app = createApp({ database });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  return { app, database };
}

function expectNoSideEffects(database) {
  expect(database).not.toHaveBeenCalled();
  expect(database.transaction).not.toHaveBeenCalled();
  expect(database.raw).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
  expect(console.warn).not.toHaveBeenCalled();
  expect(console.log).not.toHaveBeenCalled();
}

function expectParserResponse(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
  expect(response.body).toEqual({ error: { code, message: expect.any(String), details: null } });
  expect(response.text).not.toContain(qr);
  expect(response.text).not.toContain(manual);
}

describe('D-07 parser security regression (Role C)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([checkin, '/API/v1/TICKETS/CHECK-IN/?source=test'])(
    'malformed JSON returns 400 without logging credentials: %s', async (path) => {
      const { app, database } = testApp();
      const authorization = bearer({ role: 'staff' });
      const response = await request(app).post(path)
        .set('Authorization', authorization)
        .set('Cookie', 'refreshToken=synthetic-test-cookie')
        .set('Content-Type', 'application/json').send(malformed);
      expectParserResponse(response, 400, 'INVALID_JSON');
      expect(response.text).not.toContain(authorization);
      expect(response.text).not.toContain('synthetic-test-cookie');
      expectNoSideEffects(database);
    },
  );

  it('oversized JSON returns 413 without logging credentials or accessing database', async () => {
    const { app, database } = testApp();
    const response = await request(app).post(checkin)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ qrCode: qr, ticketCode: manual, padding: 'x'.repeat(110 * 1024) }));
    expectParserResponse(response, 413, 'PAYLOAD_TOO_LARGE');
    expectNoSideEffects(database);
  });

  it.each(['/api/v1/check-in/showtimes', `/api/v1/showtimes/${id}/attendees`])(
    'applies no-store before parsing for %s', async (path) => {
      const { app, database } = testApp();
      const response = await request(app).get(path)
        .set('Content-Type', 'application/json').send(malformed);
      expectParserResponse(response, 400, 'INVALID_JSON');
      expectNoSideEffects(database);
    },
  );

  it('well-formed unauthenticated check-in remains 401 and no-store', async () => {
    const { app, database } = testApp();
    const response = await request(app).post(checkin).send({ qrCode: qr });
    expectParserResponse(response, 401, 'UNAUTHORIZED');
    expectNoSideEffects(database);
  });

  it('malformed JSON on another API is sanitized with global no-store and INVALID_JSON', async () => {
    const { app, database } = testApp();
    const response = await request(app).post('/api/v1/auth/login')
      .set('Content-Type', 'application/json').send(malformed);
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code: 'INVALID_JSON', message: expect.any(String), details: null } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain(qr);
    expect(response.text).not.toContain(manual);
    expectNoSideEffects(database);
  });
});
