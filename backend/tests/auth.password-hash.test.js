import { describe, expect, it } from 'vitest';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { BCRYPT_HASH_PREFIX, createPasswordHasher, PasswordConfigError } from '../src/modules/auth/password.js';

// #158 (Role D decision): bcrypt over base64(HMAC-SHA384(password, pepper)); scrypt hashes keep working, bcrypt writes
// are behind AUTH_PASSWORD_HASH_WRITE=bcrypt. Fixtures come from the module under test, never from a bare SHA-256.
const PEPPER = 'synthetic-password-pepper-not-real-0123456789abcdef';
const OTHER_PEPPER = 'another-synthetic-pepper-not-real-0123456789abcdef';
const SECRET = 'synthetic-test-jwt-secret-not-real-32-bytes';
const bcryptHasher = (extra = {}) => createPasswordHasher({ pepper: PEPPER, read: 'dual', write: 'bcrypt', ...extra });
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
const serviceFor = (database, options = {}) => createAuthService(database, { jwtSecret: SECRET, passwordPepper: PEPPER, passwordHashRead: 'dual', passwordHashWrite: 'bcrypt', ...options });
const login = (user, password, options) => serviceFor(loginDatabase(user), options).login({ email: user.email, password });

describe('password hasher', () => {
  it('writes the versioned bcrypt scheme only when bcrypt writes are on, scrypt by default', async () => {
    expect(await bcryptHasher().hash('Password1')).toMatch(/^bcrypt-hmac-sha384\$v1\$\$2b\$12\$/);
    expect(await createPasswordHasher({}).hash('Password1')).toMatch(/^scrypt\$/);
    expect((await bcryptHasher().hash('Password1')).length).toBeLessThanOrEqual(255); // users.password_hash is varchar(255)
  });

  it('fails closed on any invalid mode, pepper or combination', async () => {
    const bad = [
      { read: 'dual' }, // dual without a pepper
      { read: 'dual', pepper: 'short' },
      { read: 'dual', write: 'bcrypt' },
      { pepper: PEPPER, write: 'bcrypt' }, // bcrypt writer needs the dual reader
      { pepper: PEPPER, read: 'dual', write: 'Bcrypt' }, // typo is not silently scrypt
      { pepper: PEPPER, read: 'both' },
    ];
    for (const settings of bad) {
      const hasher = createPasswordHasher(settings);
      expect(() => hasher.assertReady(), JSON.stringify(settings)).toThrow(PasswordConfigError);
      await expect(hasher.hash('Password1')).rejects.toBeInstanceOf(PasswordConfigError);
      await expect(hasher.verify('Password1', undefined)).rejects.toBeInstanceOf(PasswordConfigError);
    }
    for (const ok of [{}, { read: 'legacy', write: 'scrypt' }, { read: 'dual', pepper: PEPPER }, { read: 'dual', write: 'bcrypt', pepper: PEPPER }, { pepper: PEPPER }]) {
      expect(() => createPasswordHasher(ok).assertReady()).not.toThrow();
    }
  });

  it('verifies the right password only with the pepper it was written with', async () => {
    const stored = await bcryptHasher().hash('Password1');
    expect(await bcryptHasher().verify('Password1', stored)).toBe(true);
    expect(await bcryptHasher().verify('Password2', stored)).toBe(false);
    expect(await bcryptHasher({ pepper: OTHER_PEPPER }).verify('Password1', stored)).toBe(false);
    // `legacy` never accepts a bcrypt row, and without a pepper it cannot read one.
    expect(await createPasswordHasher({}).verify('Password1', stored)).toBe(false);
    expect(await bcryptHasher({ write: 'scrypt' }).verify('Password1', stored)).toBe(true); // dual reader, writer off: rollback-compatible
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
    ['128-character multibyte password (253 bytes)', `Aa1${'é'.repeat(125)}`, (p) => `${p.slice(0, -1)}e`],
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

  it('answers 503 AUTH_NOT_CONFIGURED identically for unknown, legacy and bcrypt emails when dual has no pepper, before any database work', async () => {
    const touched = [];
    const database = (table) => { touched.push(table); throw new Error('unexpected database access'); };
    database.transaction = async () => { touched.push('transaction'); throw new Error('unexpected database access'); };
    const sent = [];
    const service = createAuthService(database, {
      jwtSecret: SECRET, passwordPepper: '', passwordHashRead: 'dual', passwordHashWrite: 'bcrypt', verificationCodePepper: 'test-pepper',
      sendVerificationCode: async (message) => sent.push(message),
    });
    const calls = [
      () => service.login({ email: 'unknown@example.com', password: 'Password1' }),
      () => service.login({ email: 'legacy@example.com', password: 'Password1' }),
      () => service.verifyEmail({ email: 'modern@example.com', code: '123456', password: 'Password1' }),
      () => service.register({ email: 'new@example.com', password: 'Password1' }),
      () => service.createStaff({ email: 'staff@example.com', password: 'Password1', cinemaIds: [] }),
      () => service.resetPassword({ token: 'x'.repeat(40), password: 'Password1' }),
    ];
    for (const call of calls) expect(await call()).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
    expect(touched).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('keeps the legacy default valid and rejects a write flag typo instead of picking scrypt', async () => {
    const user = makeUser(await scryptHash('Password1'));
    expect(await login(user, 'Password1', { passwordHashRead: undefined, passwordHashWrite: undefined, passwordPepper: undefined })).toHaveProperty('accessToken');
    expect(await login(user, 'Password1', { passwordHashWrite: 'Bcrypt' })).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
  });

  it('reads a bcrypt hash with the writer off (rollback-compatible) and does not rewrite or downgrade it', async () => {
    const stored = await bcryptHasher().hash('Password1');
    const user = makeUser(stored);
    expect(await login(user, 'Password1', { passwordHashWrite: 'scrypt' })).toHaveProperty('accessToken');
    expect(user.password_hash).toBe(stored);
    const legacy = makeUser(await scryptHash('Password1'));
    const hash = legacy.password_hash;
    expect(await login(legacy, 'Password1', { passwordHashWrite: 'scrypt' })).toHaveProperty('accessToken');
    expect(legacy.password_hash).toBe(hash);
  });
});
