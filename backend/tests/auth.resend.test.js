import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createApp } from '../src/app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

function fixture(user) {
  const tokens = [];
  let committed = false;
  const database = (table) => ({
    where: (criteria) => {
      if (table === 'users') return { forUpdate: () => ({ first: async () => user?.id === criteria.id ? user : undefined }) };
      return {
        where: () => ({ limit: () => ({ select: async () => tokens.slice() }) }),
        update: () => {
          const live = tokens.filter((token) => !token.used);
          live.forEach((token) => { token.used = true; });
          return { returning: async () => live };
        },
      };
    },
    insert: (values) => {
      const id = `token-${tokens.length + 1}`;
      tokens.push({ ...values, id, used: false });
      return { returning: async () => [{ id }] };
    },
  });
  database.transaction = async (callback) => {
    committed = false;
    const result = await callback(database);
    committed = true;
    return result;
  };
  const send = vi.fn(async () => { expect(committed).toBe(true); });
  return { tokens, send, service: createAuthService(database, { verificationCodePepper: 'test-pepper', sendVerificationCode: send }) };
}

const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
describe('staff verification resend', () => {
  it.each([undefined, { id, role: 'customer', email_verified: false }, { id, role: 'staff', email_verified: true }])('rejects an ineligible account', async (user) => {
    const { service, send } = fixture(user);
    await expect(service.resendStaffVerification({ userId: id })).resolves.toEqual({ error: 'NOT_FOUND' });
    expect(send).not.toHaveBeenCalled();
  });

  it('retires old codes, sends committed codes, and enforces the limit', async () => {
    const { service, tokens, send } = fixture({ id, email: 'staff@example.com', role: 'staff', email_verified: false });
    for (let i = 0; i < 3; i += 1) {
      const result = await service.resendStaffVerification({ userId: id });
      expect(result).toEqual({ accepted: true, expiresAt: tokens[i].expires_at });
      expect(send.mock.calls[i][0]).toMatchObject({ eventId: tokens[i].id, expiresAt: tokens[i].expires_at });
    }
    expect(tokens.map((token) => token.used)).toEqual([true, true, false]);
    await expect(service.resendStaffVerification({ userId: id })).resolves.toEqual({ error: 'RATE_LIMITED' });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('enforces admin access, validates IDs, and maps service results', async () => {
    let role = 'staff';
    const database = () => ({ where: () => ({ first: async () => ({ role }), orderBy: () => ({ select: async () => [] }) }) });
    const app = createApp({ database });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    const resend = vi.fn().mockResolvedValue({ error: 'RATE_LIMITED' });
    app.locals.authService = { resendStaffVerification: resend };
    const url = `/api/v1/admin/users/${id}/resend-verification`;
    expect((await request(app).post(url).set('Authorization', bearer({ role: 'staff' }))).status).toBe(403);
    role = 'admin';
    const auth = bearer({ role: 'admin' });
    expect((await request(app).post('/api/v1/admin/users/invalid/resend-verification').set('Authorization', auth)).status).toBe(400);
    const limited = await request(app).post(url).set('Authorization', auth);
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('900');
    expect(resend).toHaveBeenCalledTimes(1);
    resend.mockResolvedValueOnce({ error: 'NOT_FOUND' }).mockResolvedValueOnce({ error: 'NOTIFICATION_UNAVAILABLE' }).mockResolvedValueOnce({ accepted: true, expiresAt: new Date('2026-01-01T00:00:00Z') });
    expect((await request(app).post(url).set('Authorization', auth)).status).toBe(404);
    expect((await request(app).post(url).set('Authorization', auth)).status).toBe(503);
    const success = await request(app).post(url).set('Authorization', auth);
    expect(success.status).toBe(202);
    expect(success.body.data).toEqual({ accepted: true, expiresAt: '2026-01-01T00:00:00.000Z' });
  });
});
