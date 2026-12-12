import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { describe, expect, it } from 'vitest';
import { createAuthService } from '../src/modules/auth/auth.service.js';

// #158: new hashes are bcrypt; hashes written before it (`scrypt$salt$hash`) keep working and are upgraded on login.
const SECRET = 'synthetic-test-jwt-secret-not-real-32-bytes';
const legacyHash = (password) => {
  const salt = 'legacy-salt';
  return `scrypt$${salt}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
};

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

const makeUser = (passwordHash) => ({ id: 'u1', email: 'customer@example.com', email_verified: true, role: 'customer', password_hash: passwordHash });
const login = (user, password) => createAuthService(loginDatabase(user), { jwtSecret: SECRET }).login({ email: user.email, password });

describe('password hashing (#158)', () => {
  it('upgrades a legacy scrypt hash to bcrypt after a correct login, and the new hash logs in', async () => {
    const user = makeUser(legacyHash('Password1'));
    expect(await login(user, 'Password1')).toHaveProperty('accessToken');
    expect(user.password_hash).toMatch(/^\$2b\$12\$/);
    expect(await login(user, 'Password1')).toHaveProperty('accessToken');
    expect(await login(user, 'Wrong-Password1')).toEqual({ error: 'UNAUTHORIZED' });
  });

  it('keeps the scrypt hash on a wrong password and on an unverified account', async () => {
    const hash = legacyHash('Password1');
    const wrong = makeUser(hash);
    expect(await login(wrong, 'Wrong-Password1')).toEqual({ error: 'UNAUTHORIZED' });
    expect(wrong.password_hash).toBe(hash);
    const unverified = { ...makeUser(hash), email_verified: false };
    expect(await login(unverified, 'Password1')).toEqual({ error: 'EMAIL_NOT_VERIFIED' });
    expect(unverified.password_hash).toBe(hash);
  });

  it('never overwrites a password that changed while the login ran', async () => {
    const user = makeUser(legacyHash('Password1'));
    const database = loginDatabase(user);
    const original = database.transaction;
    database.transaction = async (work) => {
      const result = await original(work);
      user.password_hash = legacyHash('Other-Password2'); // password reset lands before the upgrade write
      return result;
    };
    await createAuthService(database, { jwtSecret: SECRET }).login({ email: user.email, password: 'Password1' });
    expect(user.password_hash).toBe(legacyHash('Other-Password2'));
  });

  it('does not fail a login whose hash upgrade failed, and reports the failure', async () => {
    const user = makeUser(legacyHash('Password1'));
    const database = loginDatabase(user);
    const failures = [];
    const base = database;
    const failing = (table) => {
      const query = base(table);
      if (table !== 'users') return query;
      return { where: (condition) => ({ ...query.where(condition), update: async () => { throw new Error('db down'); } }) };
    };
    failing.transaction = async (work) => base.transaction(() => work(failing));
    const service = createAuthService(failing, { jwtSecret: SECRET, onPasswordUpgradeFailure: (error) => failures.push(error.message) });
    expect(await service.login({ email: user.email, password: 'Password1' })).toHaveProperty('accessToken');
    expect(failures).toEqual(['db down']);
    expect(user.password_hash).toMatch(/^scrypt\$/);
  });

  it.each([
    ['ASCII', 'A'.repeat(72), `${'A'.repeat(72)}B`],
    ['multibyte', 'é'.repeat(36), `${'é'.repeat(36)}x`],
  ])('keeps every byte of a %s password past 72 bytes significant', async (_label, password, differsAfter72) => {
    const user = makeUser(legacyHash(password));
    await login(user, password); // upgrade to bcrypt
    expect(user.password_hash).toMatch(/^\$2b\$12\$/);
    expect(await login(user, password)).toHaveProperty('accessToken');
    expect(await login(user, differsAfter72)).toEqual({ error: 'UNAUTHORIZED' });
    expect(await bcrypt.compare(password, user.password_hash)).toBe(false); // not a raw-password bcrypt hash
  });
});
