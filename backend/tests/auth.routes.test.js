import { duplicateRegistrationDatabase } from './helpers/registration-database.js';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import nodemailer from 'nodemailer';
import { createApp } from '../src/app.js';

describe('authentication API contract', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
  it.each(['/register', '/login', '/verify-email', '/refresh', '/logout'])(
    'exposes POST /api/v1/auth%s',
    async (path) => {
      const response = await request(createApp()).post(`/api/v1/auth${path}`).set('Origin', 'http://localhost:5173').send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    },
  );

  it('registers through the default route using the configured SMTP sender', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-test-jwt-secret-not-real-32-bytes');
    const sendMail = vi.fn().mockResolvedValue({});
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const tokens = [];
    const trx = (table) => ({
      insert(values) {
        if (table === 'users') return { returning: async () => [{ id: 'user-1' }] };
        tokens.push(values);
        return { returning: async () => [{ id: 'token-1' }] };
      },
    });
    const database = () => { throw new Error('unexpected query'); };
    database.transaction = async (callback) => callback(trx);
    const response = await request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });
    expect(response.status).toBe(202);
    expect(response.body).toEqual({ data: { email: 'customer@example.com', message: expect.any(String) } });
    expect(sendMail).toHaveBeenCalledOnce();
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'customer@example.com', from: 'no-reply@example.test' });
    expect(sendMail.mock.calls[0][0].text).toMatch(/\d{6}/);
    expect(tokens[0]).toHaveProperty('code_hash');
    expect(tokens[0]).not.toHaveProperty('code');
  });
  it('answers a repeated registration exactly like the first one, without exposing account data', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-test-jwt-secret-not-real-32-bytes');
    const sendMail = vi.fn().mockResolvedValue({});
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const send = async (database) => request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });
    const fresh = () => {
      const trx = (table) => ({ insert: () => (table === 'users' ? { returning: async () => [{ id: 'user-1' }] } : { returning: async () => [{ id: 'token-1' }] }) });
      const database = () => { throw new Error('unexpected query'); };
      database.transaction = async (callback) => callback(trx);
      return database;
    };
    const existing = (verified) => duplicateRegistrationDatabase({ id: 'user-1', email_verified: verified }).database;

    const created = await send(fresh());
    const repeatedUnverified = await send(existing(false));
    const repeatedVerified = await send(existing(true));

    for (const response of [repeatedUnverified, repeatedVerified]) {
      expect(response.status).toBe(created.status);
      expect(response.body).toEqual(created.body);
      expect(response.status).toBe(202);
      expect(JSON.stringify(response.body)).not.toMatch(/userId|already|CONFLICT/i);
    }
    expect(sendMail).toHaveBeenCalledTimes(3);
    expect(sendMail.mock.calls[2][0].text).toMatch(/đã có tài khoản/);
  });
  it.each(['missing', 'failure'])('compensates registration when SMTP is %s (503 only when unconfigured)', async (scenario) => {
    vi.stubEnv('SMTP_HOST', scenario === 'missing' ? '' : 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-test-jwt-secret-not-real-32-bytes');
    const sendMail = vi.fn().mockRejectedValue(new Error('SMTP unavailable'));
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const saved = { users: [], email_verification_tokens: [] };
    const database = (table) => ({ where: () => ({
      update: async (patch) => saved[table].forEach((row) => Object.assign(row, patch)),
      delete: async () => { saved[table] = []; },
    }) });
    database.transaction = async (callback) => {
      const pending = { users: [], email_verification_tokens: [] };
      const trx = (table) => ({ insert(values) {
        pending[table].push(values);
        return { returning: async () => [{ id: table === 'users' ? 'user-1' : 'token-1' }] };
      } });
      const result = await callback(trx);
      saved.users.push(...pending.users);
      saved.email_verification_tokens.push(...pending.email_verification_tokens);
      return result;
    };
    const response = await request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });
    expect(response.status).toBe(scenario === 'missing' ? 503 : 202);
    if (scenario === 'missing') expect(response.body.error.code).toBe('NOTIFICATION_UNAVAILABLE');
    expect(saved.users).toEqual([]);
    if (scenario === 'failure') expect(saved.email_verification_tokens).toEqual([expect.objectContaining({ used: true })]);
    else expect(saved.email_verification_tokens).toEqual([]);
    expect(sendMail).toHaveBeenCalledTimes(scenario === 'failure' ? 1 : 0);
  });

  it.each([true, false])('answers 202 on SMTP failure and preserves registration state (verified=%s)', async (verified) => {
    vi.stubEnv('SMTP_HOST', 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-test-jwt-secret-not-real-32-bytes');
    const sendMail = vi.fn().mockRejectedValue(new Error('SMTP unavailable'));
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const tokens = [{ used: false, code_hash: 'original-code' }];
    const { database, state } = duplicateRegistrationDatabase({ id: 'user-1', email_verified: verified }, tokens);
    const response = await request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });

    expect(response.status).toBe(202);
    if (verified) {
      expect(state.user.password_hash).toBe('original-hash');
      expect(state.tokens).toEqual(tokens);
    } else {
      expect(state.user.password_hash).toMatch(/^scrypt\$/);
      expect(state.tokens).toHaveLength(2);
      expect(state.tokens.every((token) => token.used)).toBe(true);
    }
    expect(sendMail).toHaveBeenCalledOnce();
  });

  it.each(['success', 'failure'])('uses REST for verification and account notices without SMTP fallback on %s', async (outcome) => {
    vi.stubEnv('AUTH_JWT_SECRET', 'synthetic-test-jwt-secret-not-real-32-bytes');
    vi.stubEnv('SMTP_HOST', 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    const sendMail = vi.fn();
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const delivery = () => outcome === 'failure' ? Promise.reject(new Error('REST failed')) : Promise.resolve();
    const notifications = { sendVerificationCode: vi.fn(delivery), sendAccountExistsNotice: vi.fn(delivery), sendPasswordReset: vi.fn(delivery) };
    const trx = (table) => ({ insert: () => ({ returning: async () => [{ id: table === 'users' ? 'user-1' : 'token-1' }] }) });
    const fresh = () => ({ where: () => ({ update: async () => {}, delete: async () => {} }) });
    fresh.transaction = async (callback) => callback(trx);
    const app = createApp({ database: fresh });
    app.locals.businessNotifications = notifications;
    const body = { email: 'customer@example.com', password: 'Password1' };
    expect((await request(app).post('/api/v1/auth/register').send(body)).status).toBe(202);
    expect(notifications.sendVerificationCode).toHaveBeenCalledWith(expect.objectContaining({ email: body.email, eventId: 'token-1', expiresAt: expect.any(Date) }));
    const existing = createApp({ database: duplicateRegistrationDatabase({ id: 'user-1', email_verified: true }).database });
    existing.locals.businessNotifications = notifications;
    expect((await request(existing).post('/api/v1/auth/register').send(body)).status).toBe(202);
    expect(notifications.sendAccountExistsNotice).toHaveBeenCalledWith(expect.objectContaining({ email: body.email, eventId: expect.any(String) }));
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('returns 503 AUTH_NOT_CONFIGURED over HTTP on login and refresh without mutating refresh_sessions when AUTH_JWT_SECRET is missing', async () => {
    vi.stubEnv('AUTH_JWT_SECRET', '');
    const salt = 'test-salt';
    const passwordHash = crypto.scryptSync('Password1', salt, 64).toString('hex');
    const inserted = [];
    const updated = [];
    const database = (table) => {
      if (table === 'users') {
        return {
          where: () => ({
            first: async () => ({
              id: '11111111-1111-4111-8111-111111111111',
              email: 'customer@example.com',
              role: 'customer',
              email_verified: true,
              password_hash: `scrypt$${salt}$${passwordHash}`,
            }),
          }),
        };
      }
      if (table === 'refresh_sessions') {
        return {
          where: () => ({
            forUpdate: () => ({
              first: async () => ({
                id: 'sess-1',
                user_id: '11111111-1111-4111-8111-111111111111',
                expires_at: new Date(Date.now() + 60_000),
                revoked_at: null,
                replaced_by_session_id: null,
              }),
            }),
            update: async (patch) => { updated.push(patch); return 1; },
          }),
          insert: (values) => {
            inserted.push(values);
            return { returning: async () => [{ id: 'sess-new' }] };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    };
    database.transaction = async (callback) => callback(database);

    const app = createApp({ database });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'customer@example.com', password: 'Password1' });
    expect(loginRes.status).toBe(503);
    expect(loginRes.body).toEqual({
      error: {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication service is not configured',
        details: null,
      },
    });
    expect(loginRes.headers['cache-control']).toBe('no-store');
    expect(loginRes.headers['set-cookie']).toBeUndefined();

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', 'cinema_refresh=existing-refresh-token')
      .set('X-Session-User', '11111111-1111-4111-8111-111111111111');
    expect(refreshRes.status).toBe(503);
    expect(refreshRes.body).toEqual({
      error: {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication service is not configured',
        details: null,
      },
    });
    expect(refreshRes.headers['cache-control']).toBe('no-store');
    expect(refreshRes.headers['set-cookie']).toBeUndefined();
    expect(inserted).toHaveLength(0);
    expect(updated).toHaveLength(0);
  });
});
