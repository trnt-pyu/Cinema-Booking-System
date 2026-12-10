import { describe, expect, it } from 'vitest';
import {
  loginSchema,
  registerSchema,
  sessionUserSchema,
  verifyEmailSchema,
} from '../src/modules/auth/auth.validation.js';

const email = 'user@example.com';
// 254 characters in total, with every domain label within the 63-character limit.
const longestEmail = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`;
const passwordOf = (length) => `Aa1${'x'.repeat(length - 3)}`;

describe('auth input validation', () => {
  it('normalises the email', () => {
    expect(registerSchema.parse({ email: '  User@Example.COM ', password: 'Password1' }).email).toBe(email);
  });

  it('accepts an email of 254 characters and rejects 255', () => {
    expect(longestEmail).toHaveLength(254);
    expect(loginSchema.safeParse({ email: longestEmail, password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: `a${longestEmail.replace('d'.repeat(57), 'd'.repeat(58)).slice(1)}`, password: 'x' }).success).toBe(false);
  });

  it.each([[8, true], [128, true], [7, false], [129, false]])('register password of %i characters: %s', (length, ok) => {
    expect(registerSchema.safeParse({ email, password: passwordOf(length) }).success).toBe(ok);
  });

  it.each([[128, true], [129, false], [0, false]])('login password of %i characters: %s', (length, ok) => {
    expect(loginSchema.safeParse({ email, password: 'x'.repeat(length) }).success).toBe(ok);
  });

  it.each(['password1', 'PASSWORD1', 'Password'])('rejects weak password %s', (password) => {
    expect(registerSchema.safeParse({ email, password }).success).toBe(false);
  });

  it.each(["' OR 1=1 --", { $ne: null }, ['user@example.com'], null])('rejects a non-email value %j', (value) => {
    expect(loginSchema.safeParse({ email: value, password: 'Password1' }).success).toBe(false);
  });

  it.each([undefined, 'password1', passwordOf(7), passwordOf(129)])('rejects an invalid verification password %s', (password) => {
    expect(verifyEmailSchema.safeParse({ email, code: '123456', password }).success).toBe(false);
  });

  it('requires a six-digit code and a UUID session user', () => {
    expect(verifyEmailSchema.safeParse({ email, code: '123456', password: 'Password1' }).success).toBe(true);
    for (const code of ['12345', '1234567', 'abcdef', 123456]) {
      expect(verifyEmailSchema.safeParse({ email, code, password: 'Password1' }).success).toBe(false);
    }
    expect(sessionUserSchema.safeParse('1 OR 1=1').success).toBe(false);
  });
});
