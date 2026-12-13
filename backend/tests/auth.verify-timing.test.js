import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

// Count real scrypt work so unknown and known emails are shown to cost one verify each (#140 review).
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal();
  const scrypt = vi.fn(actual.scrypt);
  return { ...actual, scrypt, default: { ...actual.default, scrypt } };
});

const { createAuthService } = await import('../src/modules/auth/auth.service.js');

const salt = 'test-salt';
const known = { id: 'u1', password_hash: `scrypt$${salt}$${crypto.scryptSync('Password1', salt, 64).toString('hex')}` };

// Minimal knex fake: records writes so "no state change" can be asserted.
function fakeDatabase(user) {
  const writes = [];
  const chain = (table) => {
    const q = {
      where: () => q, orderBy: () => q, forUpdate: () => q,
      first: async () => (table === 'users' ? user : undefined),
      update: async (values) => { writes.push({ table, values }); return 1; },
    };
    return q;
  };
  const trx = Object.assign((table) => chain(table), { raw: (sql) => sql });
  return { writes, database: Object.assign((table) => chain(table), { transaction: async (fn) => fn(trx) }) };
}

const verify = async (user, password) => {
  const { database, writes } = fakeDatabase(user);
  const service = createAuthService(database, { jwtSecret: 'test-secret-with-at-least-32-bytes!!', verificationCodePepper: 'pepper-for-tests-only-32-bytes!!!' });
  crypto.scrypt.mockClear();
  const result = await service.verifyEmail({ email: 'a@example.com', password, code: '000000' });
  return { result, calls: crypto.scrypt.mock.calls.length, writes };
};

describe('verify-email work per request (#140 review)', () => {
  it('runs one scrypt for an unknown email, answers INVALID_CODE and writes nothing', async () => {
    const out = await verify(undefined, 'Password1');
    expect(out).toEqual({ result: { error: 'INVALID_CODE' }, calls: 1, writes: [] });
  });

  it('runs one scrypt for a known email with a wrong password, same answer, no write', async () => {
    const out = await verify(known, 'Wrong-Password1');
    expect(out).toEqual({ result: { error: 'INVALID_CODE' }, calls: 1, writes: [] });
  });

  it('runs one scrypt for a known email with the right password and a wrong code', async () => {
    const out = await verify(known, 'Password1');
    expect(out.result).toEqual({ error: 'INVALID_CODE' });
    expect(out.calls).toBe(1);
  });

  it('does one scrypt per concurrent unknown-email request', async () => {
    const { database } = fakeDatabase(undefined);
    const service = createAuthService(database, { jwtSecret: 'test-secret-with-at-least-32-bytes!!', verificationCodePepper: 'pepper-for-tests-only-32-bytes!!!' });
    crypto.scrypt.mockClear();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.verifyEmail({ email: 'a@example.com', password: 'Password1', code: '000000' })));
    expect(results.every((item) => item.error === 'INVALID_CODE')).toBe(true);
    expect(crypto.scrypt.mock.calls.length).toBe(6);
  });
});
