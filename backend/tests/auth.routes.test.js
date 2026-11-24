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
    vi.stubEnv('AUTH_JWT_SECRET', 'test-secret');
    const sendMail = vi.fn().mockResolvedValue({});
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const tokens = [];
    const trx = (table) => ({
      insert(values) {
        if (table === 'users') return { returning: async () => [{ id: 'user-1' }] };
        tokens.push(values);
        return Promise.resolve();
      },
    });
    const database = () => { throw new Error('unexpected query'); };
    database.transaction = async (callback) => callback(trx);
    const response = await request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });
    expect(response.status).toBe(201);
    expect(sendMail).toHaveBeenCalledOnce();
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'customer@example.com', from: 'no-reply@example.test' });
    expect(sendMail.mock.calls[0][0].text).toMatch(/\d{6}/);
    expect(tokens[0]).toHaveProperty('code_hash');
    expect(tokens[0]).not.toHaveProperty('code');
  });
  it.each(['missing', 'failure'])('rolls back registration when SMTP is %s', async (scenario) => {
    vi.stubEnv('SMTP_HOST', scenario === 'missing' ? '' : 'smtp.test');
    vi.stubEnv('SMTP_FROM', 'no-reply@example.test');
    vi.stubEnv('AUTH_JWT_SECRET', 'test-secret');
    const sendMail = vi.fn().mockRejectedValue(new Error('SMTP unavailable'));
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    const saved = { users: [], email_verification_tokens: [] };
    const database = () => { throw new Error('unexpected query'); };
    database.transaction = async (callback) => {
      const pending = { users: [], email_verification_tokens: [] };
      const trx = (table) => ({ insert(values) {
        pending[table].push(values);
        return table === 'users' ? { returning: async () => [{ id: 'user-1' }] } : Promise.resolve();
      } });
      const result = await callback(trx);
      saved.users.push(...pending.users);
      saved.email_verification_tokens.push(...pending.email_verification_tokens);
      return result;
    };
    const response = await request(createApp({ database })).post('/api/v1/auth/register')
      .send({ email: 'customer@example.com', password: 'Password1' });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('NOTIFICATION_UNAVAILABLE');
    expect(saved).toEqual({ users: [], email_verification_tokens: [] });
    expect(sendMail).toHaveBeenCalledTimes(scenario === 'failure' ? 1 : 0);
  });
});
