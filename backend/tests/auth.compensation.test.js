import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { compensationDatabase } from './helpers/compensation-database.js';

const email = 'customer@example.test';
const options = { verificationCodePepper: 'test-pepper' };
const input = (password) => ({ email, password });
const failure = () => new Error('known non-delivery');
const existing = (role = 'customer') => ({ id: 'user-1', email, role, email_verified: false });
const oldToken = () => ({ id: 'old', user_id: 'user-1', used: false, code_hash: 'old-hash', created_at: new Date(), expires_at: new Date(Date.now() + 60_000) });
function controlledDelivery() {
  const calls = [];
  const send = vi.fn(() => new Promise((resolve, reject) => calls.push({ resolve, reject })));
  return { send, async wait(index) { await vi.waitFor(() => expect(calls.length).toBeGreaterThan(index)); return calls[index]; } };
}

describe('verification delivery compensation', () => {
  it.each(['A then B', 'B then A'])('removes an unsent fresh account after superseded deliveries fail: %s', async (order) => {
    const { database, state } = compensationDatabase();
    const delivery = controlledDelivery();
    const service = createAuthService(database, { ...options, sendVerificationCode: delivery.send });
    const a = service.register(input('Password1'));
    const first = await delivery.wait(0);
    const b = service.register(input('Password2'));
    const second = await delivery.wait(1);
    expect(state.tokens.map(({ used }) => used)).toEqual([true, false]);
    if (order === 'A then B') {
      first.reject(failure()); await expect(a).resolves.toEqual({ accepted: true });
      expect(state.tokens.map(({ used }) => used)).toEqual([true, false]);
      second.reject(failure()); await expect(b).resolves.toEqual({ accepted: true });
    } else {
      second.reject(failure()); await expect(b).resolves.toEqual({ accepted: true });
      expect(state.tokens.map(({ used }) => used)).toEqual([false]);
      first.reject(failure()); await expect(a).resolves.toEqual({ accepted: true });
    }
    expect(state.users).toEqual([]);
    expect(state.tokens).toEqual([]);
  });

  it.each(['A then B', 'B then A'])('keeps a pre-existing account when replacements fail: %s', async (order) => {
    const { database, state } = compensationDatabase({ user: existing(), tokens: [oldToken()] });
    const delivery = controlledDelivery();
    const service = createAuthService(database, { ...options, sendVerificationCode: delivery.send });
    const a = service.register(input('Password1'));
    const first = await delivery.wait(0);
    const b = service.register(input('Password2'));
    const second = await delivery.wait(1);
    if (order === 'A then B') {
      first.reject(failure()); await expect(a).resolves.toEqual({ accepted: true });
      second.reject(failure()); await expect(b).resolves.toEqual({ accepted: true });
    } else {
      second.reject(failure()); await expect(b).resolves.toEqual({ accepted: true });
      first.reject(failure()); await expect(a).resolves.toEqual({ accepted: true });
    }
    expect(state.users).toHaveLength(1);
    if (order === 'A then B') {
      expect(state.users[0].password_hash).toMatch(/^scrypt\$/);
      expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'old', used: true }, { id: 'token-1', used: true }]);
    } else {
      expect(state.users[0].password_hash).toBe('original-hash');
      expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'old', used: false }]);
    }
  });

  it('keeps the fresh account if another live code remains after both failures', async () => {
    const { database, state } = compensationDatabase();
    const delivery = controlledDelivery();
    const service = createAuthService(database, { ...options, sendVerificationCode: delivery.send });
    const a = service.register(input('Password1'));
    const first = await delivery.wait(0);
    const b = service.register(input('Password2'));
    const second = await delivery.wait(1);
    state.tokens.push({ ...oldToken(), id: 'independent' });
    first.reject(failure()); await expect(a).resolves.toEqual({ accepted: true });
    second.reject(failure()); await expect(b).resolves.toEqual({ accepted: true });
    expect(state.users).toHaveLength(1);
    expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'token-1', used: true }, { id: 'independent', used: false }]);
  });

  const changes = [['role', 'admin'], ['authorization_version', 1], ['updated_at', new Date('2030-01-01')]];
  it.each(changes)('preserves a fresh account after an admin changes %s', async (field, value) => {
    const { database, state } = compensationDatabase();
    const service = createAuthService(database, { ...options, sendVerificationCode: async () => { state.users[0][field] = value; throw failure(); } });
    await expect(service.register(input('Password1'))).resolves.toEqual({ accepted: true });
    expect(state.users).toHaveLength(1);
    expect(state.users[0][field]).toEqual(value);
    expect(state.tokens).toEqual([expect.objectContaining({ used: true })]);
  });

  it.each(changes)('does not restore a replacement after an admin changes %s', async (field, value) => {
    const { database, state } = compensationDatabase({ user: existing(), tokens: [oldToken()] });
    const service = createAuthService(database, { ...options, sendVerificationCode: async () => { state.users[0][field] = value; throw failure(); } });
    await expect(service.register(input('Password1'))).resolves.toEqual({ accepted: true });
    expect(state.users).toHaveLength(1);
    expect(state.users[0][field]).toEqual(value);
    expect(state.users[0].password_hash).toMatch(/^scrypt\$/);
    expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'old', used: true }, { id: 'token-1', used: true }]);
  });

  it.each([['valid', 60_000, false], ['expired', -60_000, true]])('restores a %s old staff code only if still valid', async (_label, offset, used) => {
    const old = { ...oldToken(), expires_at: new Date(Date.now() + offset) };
    const { database, state } = compensationDatabase({ user: existing('staff'), tokens: [old] });
    const service = createAuthService(database, { ...options, sendVerificationCode: async () => { throw failure(); } });
    await expect(service.resendStaffVerification({ userId: 'user-1' })).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE', unconfirmed: false });
    expect(state.tokens.map(({ id, used: value }) => ({ id, used: value }))).toEqual([{ id: 'old', used }, { id: 'token-1', used: true }]);
  });

  it('keeps the new staff code live when delivery is unconfirmed', async () => {
    const { database, state } = compensationDatabase({ user: existing('staff'), tokens: [oldToken()] });
    const service = createAuthService(database, { ...options, sendVerificationCode: async () => { throw Object.assign(new Error('unknown'), { code: 'NOTIFICATION_DELIVERY_UNCONFIRMED' }); } });
    await expect(service.resendStaffVerification({ userId: 'user-1' })).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE', unconfirmed: true });
    expect(state.tokens.map(({ id, used }) => ({ id, used }))).toEqual([{ id: 'old', used: true }, { id: 'token-1', used: false }]);
  });

  it('counts failed staff resends toward the three per 15 minute quota', async () => {
    const { database, state } = compensationDatabase({ user: existing('staff') });
    const sendVerificationCode = vi.fn(async () => { throw failure(); });
    const service = createAuthService(database, { ...options, sendVerificationCode });
    for (let i = 0; i < 3; i += 1) {
      await expect(service.resendStaffVerification({ userId: 'user-1' })).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE', unconfirmed: false });
    }
    await expect(service.resendStaffVerification({ userId: 'user-1' })).resolves.toEqual({ error: 'RATE_LIMITED' });
    expect(sendVerificationCode).toHaveBeenCalledTimes(3);
    expect(state.tokens).toHaveLength(3);
    expect(state.tokens.every((token) => token.used)).toBe(true);
  });
});
