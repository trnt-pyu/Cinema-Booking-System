import { describe, expect, it } from 'vitest';
import { createAuthService } from '../src/modules/auth/auth.service.js';

// Flow 02 (register, verify email, log in) against an in-memory database, so the
// failure cases run in unit tests and not only in the PostgreSQL integration scripts.
function memoryDatabase() {
  const tables = { users: [], email_verification_tokens: [], refresh_sessions: [] };
  let sequence = 0;
  const matches = (row, filters) => filters.every((test) => test(row));
  function query(name) {
    const filters = [];
    const builder = {
      where(criteria, operator, value) {
        if (typeof criteria === 'string') {
          filters.push((row) => operator === '>' && row[criteria] > value);
        } else {
          filters.push((row) => Object.entries(criteria).every(([key, expected]) => row[key] === expected));
        }
        return builder;
      },
      orderBy: () => builder,
      forUpdate: () => builder,
      first: async () => tables[name].find((row) => matches(row, filters)),
      update: async (values) => {
        const rows = tables[name].filter((row) => matches(row, filters));
        rows.forEach((row) => Object.assign(row, values));
        return rows.length;
      },
      insert(values) {
        const row = { id: `${name}-${++sequence}`, used: false, ...values };
        tables[name].push(row);
        const result = Promise.resolve([row]);
        result.returning = async () => [row];
        return result;
      },
    };
    return builder;
  }
  const database = (name) => query(name);
  database.transaction = async (callback) => callback((name) => query(name));
  return { database, tables };
}

const options = { jwtSecret: 'synthetic-test-jwt-secret-not-real-32-bytes', verificationCodePepper: 'test-pepper' };
const EMAIL = 'customer@example.com';
const PASSWORD = 'Password1';

async function registered() {
  const { database, tables } = memoryDatabase();
  const sent = [];
  const service = createAuthService(database, { ...options, sendVerificationCode: async (mail) => sent.push(mail) });
  const result = await service.register({ email: EMAIL, password: PASSWORD });
  expect(result.error).toBeUndefined();
  return { service, tables, code: sent[0].code };
}

describe('Flow 02: verify email', () => {
  it('rejects a wrong code and keeps the account unverified and the right code usable', async () => {
    const { service, tables, code } = await registered();
    const wrong = code === '000000' ? '111111' : '000000';

    await expect(service.verifyEmail({ email: EMAIL, password: PASSWORD, code: wrong })).resolves.toEqual({ error: 'INVALID_CODE' });
    expect(tables.users[0].email_verified).toBe(false);
    expect(tables.email_verification_tokens[0].used).toBe(false);
    await expect(service.verifyEmail({ email: EMAIL, password: PASSWORD, code })).resolves.toEqual({ email: EMAIL, emailVerified: true });
  });

  it('rejects an expired code', async () => {
    const { service, tables, code } = await registered();
    tables.email_verification_tokens[0].expires_at = new Date(Date.now() - 1000);

    await expect(service.verifyEmail({ email: EMAIL, password: PASSWORD, code })).resolves.toEqual({ error: 'INVALID_CODE' });
    expect(tables.users[0].email_verified).toBe(false);
  });

  it('rejects a code that was already used', async () => {
    const { service, code } = await registered();

    await expect(service.verifyEmail({ email: EMAIL, password: PASSWORD, code })).resolves.toEqual({ email: EMAIL, emailVerified: true });
    await expect(service.verifyEmail({ email: EMAIL, password: PASSWORD, code })).resolves.toEqual({ error: 'INVALID_CODE' });
  });

  it('answers an unknown email exactly like a wrong code', async () => {
    const { service, code } = await registered();

    await expect(service.verifyEmail({ email: 'nobody@example.com', password: PASSWORD, code })).resolves.toEqual({ error: 'INVALID_CODE' });
  });

  it('does not let a code issued to one account verify another', async () => {
    const { database, tables } = memoryDatabase();
    const sent = [];
    const service = createAuthService(database, { ...options, sendVerificationCode: async (mail) => sent.push(mail) });
    await service.register({ email: EMAIL, password: PASSWORD });
    await service.register({ email: 'other@example.com', password: PASSWORD });

    await expect(service.verifyEmail({ email: 'other@example.com', password: PASSWORD, code: sent[0].code })).resolves.toEqual(
      sent[0].code === sent[1].code ? { email: 'other@example.com', emailVerified: true } : { error: 'INVALID_CODE' },
    );
    expect(tables.users.find((user) => user.email === EMAIL).email_verified).toBe(false);
  });
});

describe('Flow 02: log in', () => {
  it('refuses a correct password until the email is verified, then issues a session', async () => {
    const { service, tables, code } = await registered();

    await expect(service.login({ email: EMAIL, password: PASSWORD })).resolves.toEqual({ error: 'EMAIL_NOT_VERIFIED' });
    expect(tables.refresh_sessions).toHaveLength(0);

    await service.verifyEmail({ email: EMAIL, password: PASSWORD, code });
    const session = await service.login({ email: EMAIL, password: PASSWORD });

    expect(session.accessToken).toEqual(expect.any(String));
    expect(session.refreshToken).toEqual(expect.any(String));
    expect(tables.refresh_sessions).toHaveLength(1);
  });

  it('answers a wrong password and an unknown email the same way, before any email-verified hint', async () => {
    const { service, tables, code } = await registered();
    await service.verifyEmail({ email: EMAIL, password: PASSWORD, code });

    const wrongPassword = await service.login({ email: EMAIL, password: 'Wrong-Password1' });
    const unknownEmail = await service.login({ email: 'nobody@example.com', password: PASSWORD });

    expect(wrongPassword).toEqual({ error: 'UNAUTHORIZED' });
    expect(unknownEmail).toEqual(wrongPassword);
    expect(tables.refresh_sessions).toHaveLength(0);
  });

  it('does not reveal that an unverified account exists when the password is wrong', async () => {
    const { service } = await registered();

    await expect(service.login({ email: EMAIL, password: 'Wrong-Password1' })).resolves.toEqual({ error: 'UNAUTHORIZED' });
  });
});
