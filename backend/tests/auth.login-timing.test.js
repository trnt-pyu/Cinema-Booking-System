import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

// Count real scrypt work so the test proves the unknown-email branch hashes too (#139).
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal();
  const scrypt = vi.fn(actual.scrypt);
  return { ...actual, scrypt, default: { ...actual.default, scrypt } };
});

const { createAuthService } = await import('../src/modules/auth/auth.service.js');

const salt = 'test-salt';
const realHash = `scrypt$${salt}$${crypto.scryptSync('Password1', salt, 64).toString('hex')}`;
const known = { id: 'u1', email_verified: true, password_hash: realHash };
const databaseFor = (user) => () => ({ where: () => ({ first: async () => user }) });
const login = (user, password) => createAuthService(databaseFor(user), { jwtSecret: 'test-secret-with-at-least-32-bytes!!' })
  .login({ email: 'customer@example.com', password });
// Only a scrypt run triggered by login counts; the fixture hash above was built before the counter is read.
const scryptCalls = async (run) => {
  crypto.scrypt.mockClear();
  const result = await run();
  return { result, calls: crypto.scrypt.mock.calls.length };
};

describe('login timing (#139)', () => {
  it('runs exactly one scrypt for an unknown email on the very first request (cold start)', async () => {
    const { result, calls } = await scryptCalls(() => login(undefined, 'Password1'));
    expect(result).toEqual({ error: 'UNAUTHORIZED' });
    expect(calls).toBe(1);
  });

  it('runs one scrypt for a known email with a wrong password and gives the same answer', async () => {
    const unknown = await scryptCalls(() => login(undefined, 'Password1'));
    const wrong = await scryptCalls(() => login(known, 'Wrong-Password1'));
    expect(wrong.calls).toBe(1);
    expect(wrong.result).toEqual(unknown.result);
  });

  it('does one scrypt per concurrent unknown-email request', async () => {
    const { result, calls } = await scryptCalls(() => Promise.all(Array.from({ length: 6 }, () => login(undefined, 'Password1'))));
    expect(result.every((item) => item.error === 'UNAUTHORIZED')).toBe(true);
    expect(calls).toBe(6);
  });

  it('never creates a session for an unknown email, even with the placeholder password', async () => {
    const { result, calls } = await scryptCalls(() => login(undefined, 'a16-placeholder-password-not-for-use'));
    expect(result).toEqual({ error: 'UNAUTHORIZED' });
    expect(calls).toBe(1);
  });
});
