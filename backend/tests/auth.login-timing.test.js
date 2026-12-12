import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { describe, expect, it, vi } from 'vitest';

// Count real bcrypt work so the test proves the unknown-email branch hashes too (#139, bcrypt since #158).
vi.mock('bcrypt', async (importOriginal) => {
  const actual = await importOriginal();
  const compare = vi.fn(actual.default.compare);
  return { ...actual, default: { ...actual.default, compare } };
});

const { createAuthService } = await import('../src/modules/auth/auth.service.js');

const prehash = (password) => crypto.createHash('sha256').update(password, 'utf8').digest('base64');
const realHash = await bcrypt.hash(prehash('Password1'), 12);
const known = { id: 'u1', email_verified: true, password_hash: realHash };
const databaseFor = (user) => () => ({ where: () => ({ first: async () => user }) });
const login = (user, password) => createAuthService(databaseFor(user), { jwtSecret: 'test-secret-with-at-least-32-bytes!!' })
  .login({ email: 'customer@example.com', password });
// Only a compare triggered by login counts; the fixture hash above was built without compare.
const bcryptCalls = async (run) => {
  bcrypt.compare.mockClear();
  const result = await run();
  return { result, calls: bcrypt.compare.mock.calls.length };
};

describe('login timing (#139)', () => {
  it('runs exactly one bcrypt compare for an unknown email on the very first request (cold start)', async () => {
    const { result, calls } = await bcryptCalls(() => login(undefined, 'Password1'));
    expect(result).toEqual({ error: 'UNAUTHORIZED' });
    expect(calls).toBe(1);
  });

  it('runs one bcrypt compare for a known email with a wrong password and gives the same answer', async () => {
    const unknown = await bcryptCalls(() => login(undefined, 'Password1'));
    const wrong = await bcryptCalls(() => login(known, 'Wrong-Password1'));
    expect(wrong.calls).toBe(1);
    expect(wrong.result).toEqual(unknown.result);
  });

  it('does one bcrypt compare per concurrent unknown-email request', async () => {
    const { result, calls } = await bcryptCalls(() => Promise.all(Array.from({ length: 6 }, () => login(undefined, 'Password1'))));
    expect(result.every((item) => item.error === 'UNAUTHORIZED')).toBe(true);
    expect(calls).toBe(6);
  });

  it('never creates a session for an unknown email, even with the placeholder password', async () => {
    const { result, calls } = await bcryptCalls(() => login(undefined, 'a16-placeholder-password-not-for-use'));
    expect(result).toEqual({ error: 'UNAUTHORIZED' });
    expect(calls).toBe(1);
  });
});
