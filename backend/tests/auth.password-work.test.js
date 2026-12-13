import { describe, expect, it, vi } from 'vitest';

// Count real work (scrypt and bcrypt.compare) so every request is shown to cost the same, whichever scheme the
// account uses or whether the email exists (#139, #140, #158). Counted around the call, never from the fixture build.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal();
  const scrypt = vi.fn(actual.scrypt);
  return { ...actual, scrypt, default: { ...actual.default, scrypt } };
});
vi.mock('bcrypt', async (importOriginal) => {
  const actual = await importOriginal();
  const compare = vi.fn(actual.default.compare);
  return { ...actual, default: { ...actual.default, compare } };
});

const crypto = (await import('node:crypto')).default;
const bcrypt = (await import('bcrypt')).default;
const { createAuthService } = await import('../src/modules/auth/auth.service.js');
const { createPasswordHasher } = await import('../src/modules/auth/password.js');

const PEPPER = 'synthetic-password-pepper-not-real-0123456789abcdef';
const SECRET = 'synthetic-test-jwt-secret-not-real-32-bytes';
const legacy = await createPasswordHasher({}).hash('Password1');
const modern = await createPasswordHasher({ pepper: PEPPER, read: 'dual', write: 'bcrypt' }).hash('Password1');

const databaseFor = (user) => {
  const database = () => ({ where: () => ({ first: async () => user }) });
  database.transaction = async () => { throw new Error('a wrong password must not open a transaction'); };
  return database;
};
const work = async (run) => {
  crypto.scrypt.mockClear();
  bcrypt.compare.mockClear();
  await run();
  return { scrypt: crypto.scrypt.mock.calls.length, bcrypt: bcrypt.compare.mock.calls.length };
};
const service = (user, options) => createAuthService(databaseFor(user), { jwtSecret: SECRET, verificationCodePepper: 'test-pepper', ...options });
const withPepper = { passwordPepper: PEPPER, passwordHashRead: 'dual' };
const loginWrong = (user, options) => work(() => service(user, options).login({ email: 'a@example.com', password: 'Wrong-Password1' }));
const verifyWrong = (user, options) => work(() => service(user, options).verifyEmail({ email: 'a@example.com', password: 'Wrong-Password1', code: '000000' }));

describe.each([['login', loginWrong], ['verify-email', verifyWrong]])('%s work per request', (_name, run) => {
  it('in dual mode: unknown email, legacy account and bcrypt account each do one scrypt and one bcrypt compare', async () => {
    for (const user of [undefined, { id: 'u1', email_verified: true, password_hash: legacy }, { id: 'u1', email_verified: true, password_hash: modern }]) {
      expect(await run(user, withPepper)).toEqual({ scrypt: 1, bcrypt: 1 });
    }
  });

  it('in legacy mode (default): every request does exactly one scrypt and no bcrypt', async () => {
    for (const user of [undefined, { id: 'u1', email_verified: true, password_hash: legacy }]) {
      expect(await run(user, {})).toEqual({ scrypt: 1, bcrypt: 0 });
    }
  });
});
