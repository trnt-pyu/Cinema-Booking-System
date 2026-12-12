import { describe, expect, it } from 'vitest';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { BCRYPT_HASH_PREFIX, createPasswordHasher, PasswordConfigError } from '../src/modules/auth/password.js';

// #158 (Role D decision): bcrypt over base64(HMAC-SHA384(password, pepper)); scrypt hashes keep working, bcrypt writes
// are behind AUTH_PASSWORD_HASH_WRITE=bcrypt. Fixtures come from the module under test, never from a bare SHA-256.
const PEPPER = 'synthetic-password-pepper-not-real-0123456789abcdef';
const OTHER_PEPPER = 'another-synthetic-pepper-not-real-0123456789abcdef';
const SECRET = 'synthetic-test-jwt-secret-not-real-32-bytes';
const bcryptHasher = (extra = {}) => createPasswordHasher({ pepper: PEPPER, writeBcrypt: true, ...extra });
const scryptHash = (password) => createPasswordHasher({}).hash(password);

// One user row; `update` honours the compare-and-set on password_hash like SQL would.
function loginDatabase(user) {
  const database = (table) => {
    if (table === 'refresh_sessions') return { insert: () => ({ returning: async () => [{ id: 'session-1' }] }) };
    return {
      where: (condition) => ({
        first: async () => ({ ...user }),
        forUpdate: () => ({ first: async () => ({ ...user }) }),
        update: async (values) => {
          if (condition.password_hash !== undefined && condition.password_hash !== user.password_hash) return 0;
          Object.assign(user, values);
          return 1;
        },
      }),
    };
  };
  database.transaction = async (work) => work(database);
  return database;
}

const makeUser = (passwordHash, extra = {}) => ({ id: 'u1', email: 'customer@example.com', email_verified: true, role: 'customer', password_hash: passwordHash, ...extra });
const serviceFor = (database, options = {}) => createAuthService(database, { jwtSecret: SECRET, passwordPepper: PEPPER, passwordHashWrite: 'bcrypt', ...options });
const login = (user, password, options) => serviceFor(loginDatabase(user), options).login({ email: user.email, password });

describe('password hasher', () => {
  it('writes the versioned bcrypt scheme only when bcrypt writes are on, scrypt by default', async () => {
    expect(await bcryptHasher().hash('Password1')).toMatch(/^bcrypt-hmac-sha384\$v1\$\$2b\$12\$/);
    expect(await createPasswordHasher({ pepper: PEPPER }).hash('Password1')).toMatch(/^scrypt\$/);
    expect((await bcryptHasher().hash('Password1')).length).toBeLessThanOrEqual(255); // users.password_hash is varchar(255)
  });

  it('fails closed when bcrypt writes are on but the pepper is missing or short', async () => {
    await expect(createPasswordHasher({ writeBcrypt: true }).hash('Password1')).rejects.toBeInstanceOf(PasswordConfigError);
    await expect(createPasswordHasher({ pepper: 'short', writeBcrypt: true }).hash('Password1')).rejects.toBeInstanceOf(PasswordConfigError);
  });

  it('verifies the right password only with the pepper it was written with', async () => {
    const stored = await bcryptHasher().hash('Password1');
    expect(await bcryptHasher().verify('Password1', stored)).toBe(true);
    expect(await bcryptHasher().verify('Password2', stored)).toBe(false);
    expect(await bcryptHasher({ pepper: OTHER_PEPPER }).verify('Password1', stored)).toBe(false);
    await expect(createPasswordHasher({}).verify('Password1', stored)).rejects.toBeInstanceOf(PasswordConfigError);
  });

  it('does not treat a bare bcrypt or unknown-scheme value as a valid hash', async () => {
    const bare = stored => stored.slice(BCRYPT_HASH_PREFIX.length);
    const stored = await bcryptHasher().hash('Password1');
    expect(await bcryptHasher().verify('Password1', bare(stored))).toBe(false);
    expect(await bcryptHasher().verify('Password1', 'plaintext-or-garbage')).toBe(false);
    expect(await bcryptHasher().verify('Password1', undefined)).toBe(false);
  });

  it.each([
    ['128 ASCII characters', 'A1a'.padEnd(128, 'x'), (p) => `${p.slice(0, -1)}y`],
    ['multibyte password past 72 bytes', `Aa1${'é'.repeat(60)}`, (p) => `${p.slice(0, -1)}e`],
  ])('keeps every byte of a %s significant (no 72-byte truncation)', async (_label, password, mutate) => {
    const stored = await bcryptHasher().hash(password);
    expect(await bcryptHasher().verify(password, stored)).toBe(true);
    expect(await bcryptHasher().verify(mutate(password), stored)).toBe(false);
  });
});

describe('login with the bcrypt scheme (#158)', () => {
  it('upgrades a legacy scrypt hash after a correct login, and the new hash logs in', async () => {
    const user = makeUser(await scryptHash('Password1'));
    expect(await login(user, 'Password1')).toHaveProperty('accessToken');
    expect(user.password_hash.startsWith(BCRYPT_HASH_PREFIX)).toBe(true);
    expect(await login(user, 'Password1')).toHaveProperty('accessToken');
    expect(await login(user, 'Wrong-Password1')).toEqual({ error: 'UNAUTHORIZED' });
  });

  it('keeps writing nothing new while bcrypt writes are off (rollback-safe default)', async () => {
    const hash = await scryptHash('Password1');
    const user = makeUser(hash);
    expect(await login(user, 'Password1', { passwordHashWrite: undefined })).toHaveProperty('accessToken');
    expect(user.password_hash).toBe(hash);
  });

  it('keeps the scrypt hash on a wrong password and on an unverified account', async () => {
    const hash = await scryptHash('Password1');
    const wrong = makeUser(hash);
    expect(await login(wrong, 'Wrong-Password1')).toEqual({ error: 'UNAUTHORIZED' });
    expect(wrong.password_hash).toBe(hash);
    const unverified = makeUser(hash, { email_verified: false });
    expect(await login(unverified, 'Password1')).toEqual({ error: 'EMAIL_NOT_VERIFIED' });
    expect(unverified.password_hash).toBe(hash);
  });

  it('never overwrites a password that changed while the login ran', async () => {
    const user = makeUser(await scryptHash('Password1'));
    const database = loginDatabase(user);
    const original = database.transaction;
    const changed = await scryptHash('Other-Password2');
    database.transaction = async (work) => {
      const result = await original(work);
      user.password_hash = changed; // password reset lands before the upgrade write
      return result;
    };
    await serviceFor(database).login({ email: user.email, password: 'Password1' });
    expect(user.password_hash).toBe(changed);
  });

  it('does not fail a login whose hash upgrade failed, and reports the failure', async () => {
    const hash = await scryptHash('Password1');
    const user = makeUser(hash);
    const base = loginDatabase(user);
    const failing = (table) => {
      const query = base(table);
      if (table !== 'users') return query;
      return { where: (condition) => ({ ...query.where(condition), update: async () => { throw new Error('db down'); } }) };
    };
    failing.transaction = async (work) => base.transaction(() => work(failing));
    const failures = [];
    const service = serviceFor(failing, { onPasswordUpgradeFailure: (error) => failures.push(error.message) });
    expect(await service.login({ email: user.email, password: 'Password1' })).toHaveProperty('accessToken');
    expect(failures).toEqual(['db down']);
    expect(user.password_hash).toBe(hash);
  });

  it('fails closed with AUTH_NOT_CONFIGURED when a bcrypt account meets a missing pepper', async () => {
    const user = makeUser(await bcryptHasher().hash('Password1'));
    expect(await login(user, 'Password1', { passwordPepper: '' })).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
  });

  it('fails closed on register and reset when bcrypt writes are on without a pepper', async () => {
    const database = () => { throw new Error('unexpected database access'); };
    const service = createAuthService(database, {
      jwtSecret: SECRET, passwordPepper: '', passwordHashWrite: 'bcrypt', verificationCodePepper: 'test-pepper', sendVerificationCode: async () => {},
    });
    expect(await service.register({ email: 'a@example.com', password: 'Password1' })).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
    expect(await service.resetPassword({ token: 'x'.repeat(40), password: 'Password1' })).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
  });
});
