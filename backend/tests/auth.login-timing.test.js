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
const databaseFor = (user) => () => ({ where: () => ({ first: async () => user }) });
const login = (user, password) => createAuthService(databaseFor(user), { jwtSecret: 'test-secret' })
  .login({ email: 'customer@example.com', password });

describe('login timing (#139)', () => {
  it('runs one scrypt for an unknown email, like a known email with a wrong password, with the same answer', async () => {
    await login(undefined, 'Password1'); // warm-up builds the cached placeholder hash
    crypto.scrypt.mockClear();

    const unknown = await login(undefined, 'Password1');
    const unknownCalls = crypto.scrypt.mock.calls.length;
    crypto.scrypt.mockClear();
    const known = await login({ id: 'u1', email_verified: true, password_hash: realHash }, 'Wrong-Password1');

    expect(unknown).toEqual({ error: 'UNAUTHORIZED' });
    expect(known).toEqual(unknown);
    expect(unknownCalls).toBe(1);
    expect(crypto.scrypt.mock.calls.length).toBe(1);
  });
});
