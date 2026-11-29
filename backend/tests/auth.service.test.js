import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { verifyAccessToken } from '../src/middleware/auth.middleware.js';

function databaseReturning(user) {
  return () => ({
    where() {
      return {
        first: async () => user,
      };
    },
  });
}

function registrationDatabase() {
  const state = { users: [], tokens: [], committed: false };
  const trx = (table) => ({
    insert(values) {
      if (table === 'users') {
        state.users.push(values);
        return { returning: async () => [{ id: 'user-1' }] };
      }
      state.tokens.push(values);
      return Promise.resolve([1]);
    },
  });
  const database = () => {
    throw new Error('unexpected query outside transaction');
  };
  database.transaction = async (callback) => {
    const result = await callback(trx);
    state.committed = true;
    return result;
  };
  return { database, state };
}

function verificationDatabase(whereCalls, token) {
  const database = (table) => {
    if (table === 'users') {
      return {
        where: () => ({
          first: async () => ({ id: 'user-1', email: 'customer@example.com' }),
        }),
      };
    }
    if (table === 'email_verification_tokens') {
      return {
        where(criteria) {
          whereCalls.push(criteria);
          return this;
        },
        orderBy() {
          return this;
        },
        first: async () => token,
      };
    }
    throw new Error(`unexpected table ${table}`);
  };
  const trx = () => ({
    where() {
      return { update: async () => 1 };
    },
    update: async () => 1,
  });
  database.transaction = async (callback) => callback(trx);
  return database;
}

describe('authentication service', () => {
  it('rejects login after valid credentials when email is unverified', async () => {
    const salt = 'test-salt';
    const passwordHash = crypto.scryptSync('Password1', salt, 64).toString('hex');
    const database = databaseReturning({
      id: 'user-1',
      email: 'customer@example.com',
      email_verified: false,
      password_hash: `scrypt$${salt}$${passwordHash}`,
    });

    await expect(
      createAuthService(database, { jwtSecret: 'test-secret' }).login({
        email: 'customer@example.com',
        password: 'Password1',
      }),
    ).resolves.toEqual({ error: 'EMAIL_NOT_VERIFIED' });
  });

  it('delivers the verification code but stores only its hash', async () => {
    const { database, state } = registrationDatabase();
    const delivered = [];
    const service = createAuthService(database, {
      jwtSecret: 'test-secret',
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async (payload) => delivered.push(payload),
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ userId: 'user-1' });

    expect(state.committed).toBe(true);
    expect(delivered).toHaveLength(1);
    expect(delivered[0].email).toBe('customer@example.com');
    expect(delivered[0].code).toMatch(/^\d{6}$/);
    expect(state.tokens).toHaveLength(1);
    expect(state.tokens[0]).not.toHaveProperty('code');
    expect(state.tokens[0].code_hash).toBe(
      crypto.createHmac('sha256', 'test-pepper').update(delivered[0].code).digest('hex'),
    );
  });

  it('fails registration instead of silently skipping verification delivery', async () => {
    const { database, state } = registrationDatabase();
    const service = createAuthService(database, {
      jwtSecret: 'test-secret',
      verificationCodePepper: 'test-pepper',
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE' });
    expect(state.committed).toBe(false);
  });

  it('rolls back registration when the verification sender fails', async () => {
    const { database, state } = registrationDatabase();
    const service = createAuthService(database, {
      jwtSecret: 'test-secret',
      verificationCodePepper: 'test-pepper',
      sendVerificationCode: async () => {
        throw new Error('SMTP unavailable');
      },
    });

    await expect(
      service.register({ email: 'customer@example.com', password: 'Password1' }),
    ).resolves.toEqual({ error: 'NOTIFICATION_UNAVAILABLE' });
    expect(state.committed).toBe(false);
  });

  it('verifies email by comparing the hash of the submitted code', async () => {
    const whereCalls = [];
    const database = verificationDatabase(whereCalls, { id: 'token-1' });
    const service = createAuthService(database, {
      jwtSecret: 'test-secret',
      verificationCodePepper: 'test-pepper',
    });

    await expect(
      service.verifyEmail({ email: 'customer@example.com', code: '123456' }),
    ).resolves.toEqual({ email: 'customer@example.com', emailVerified: true });

    expect(whereCalls[0]).toEqual({
      user_id: 'user-1',
      code_hash: crypto.createHmac('sha256', 'test-pepper').update('123456').digest('hex'),
      used: false,
    });
    expect(whereCalls[0]).not.toHaveProperty('code');
  });

  it('includes cinemaId from staff_assignments in JWT for manager login', async () => {
    const salt = 'test-salt';
    const passwordHash = crypto.scryptSync('Password1', salt, 64).toString('hex');
    const database = (table) => {
      if (table === 'users') {
        return {
          where: () => ({
            first: async () => ({
              id: 'mgr-1',
              email: 'manager@example.com',
              role: 'manager',
              email_verified: true,
              password_hash: `scrypt$${salt}$${passwordHash}`,
            }),
          }),
        };
      }
      if (table === 'staff_assignments') {
        return {
          where: ({ user_id }) => ({
            first: async () => (user_id === 'mgr-1' ? { cinema_id: 'cinema-99' } : undefined),
          }),
        };
      }
      if (table === 'refresh_sessions') {
        return { insert: () => ({ returning: async () => [{ id: 'sess-1' }] }) };
      }
      throw new Error(`unexpected table ${table}`);
    };
    const service = createAuthService(database, {
      jwtSecret: 'test-secret',
      verificationCodePepper: 'test-pepper',
    });

    const out = await service.login({ email: 'manager@example.com', password: 'Password1' });
    const claims = await verifyAccessToken(out.accessToken, 'test-secret');

    expect(claims).toEqual({ userId: 'mgr-1', role: 'manager', cinemaId: 'cinema-99' });
  });
});
