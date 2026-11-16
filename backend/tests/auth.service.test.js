import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { createAuthService } from '../src/modules/auth/auth.service.js';

function databaseReturning(user) {
  return () => ({
    where() {
      return {
        first: async () => user,
      };
    },
  });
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
});
