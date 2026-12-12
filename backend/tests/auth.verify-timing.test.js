import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { describe, expect, it, vi } from 'vitest';

// Count real bcrypt work so unknown and known emails are shown to cost one verify each (#140 review, bcrypt since #158).
vi.mock('bcrypt', async (importOriginal) => {
  const actual = await importOriginal();
  const compare = vi.fn(actual.default.compare);
  return { ...actual, default: { ...actual.default, compare } };
});

const { createAuthService } = await import('../src/modules/auth/auth.service.js');

const prehash = (password) => crypto.createHash('sha256').update(password, 'utf8').digest('base64');
const known = { id: 'u1', password_hash: await bcrypt.hash(prehash('Password1'), 12) };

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
  const service = createAuthService(database, { jwtSecret: 'test-secret-with-at-least-32-bytes!!', verificationPepper: 'pepper-for-tests-only-32-bytes!!!' });
  bcrypt.compare.mockClear();
  const result = await service.verifyEmail({ email: 'a@example.com', password, code: '000000' });
  return { result, calls: bcrypt.compare.mock.calls.length, writes };
};

describe('verify-email work per request (#140 review)', () => {
  it('runs one bcrypt compare for an unknown email, answers INVALID_CODE and writes nothing', async () => {
    const out = await verify(undefined, 'Password1');
    expect(out).toEqual({ result: { error: 'INVALID_CODE' }, calls: 1, writes: [] });
  });

  it('runs one bcrypt compare for a known email with a wrong password, same answer, no write', async () => {
    const out = await verify(known, 'Wrong-Password1');
    expect(out).toEqual({ result: { error: 'INVALID_CODE' }, calls: 1, writes: [] });
  });

  it('runs one bcrypt compare for a known email with the right password and a wrong code', async () => {
    const out = await verify(known, 'Password1');
    expect(out.result).toEqual({ error: 'INVALID_CODE' });
    expect(out.calls).toBe(1);
  });

  it('does one bcrypt compare per concurrent unknown-email request', async () => {
    const { database } = fakeDatabase(undefined);
    const service = createAuthService(database, { jwtSecret: 'test-secret-with-at-least-32-bytes!!', verificationPepper: 'pepper-for-tests-only-32-bytes!!!' });
    bcrypt.compare.mockClear();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.verifyEmail({ email: 'a@example.com', password: 'Password1', code: '000000' })));
    expect(results.every((item) => item.error === 'INVALID_CODE')).toBe(true);
    expect(bcrypt.compare.mock.calls.length).toBe(6);
  });
});
