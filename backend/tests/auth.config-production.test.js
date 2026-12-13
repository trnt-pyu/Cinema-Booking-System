import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { assertPasswordConfigForProduction, assertUserJwtSecretForProduction, assertVerificationPepperForProduction, isPasswordPepperConfigured } from '../src/config/auth.js';

describe('assertUserJwtSecretForProduction', () => {
  it('rejects a missing or short secret in production', () => {
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production' })).toThrow(/32/);
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'x'.repeat(31) })).toThrow(/32/);
  });
  it('counts UTF-8 bytes, not characters', () => {
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'é'.repeat(15) })).toThrow(/32/);
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'é'.repeat(16) })).not.toThrow();
  });
  it('accepts 32 bytes in production and anything outside production', () => {
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'x'.repeat(32) })).not.toThrow();
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertUserJwtSecretForProduction({})).not.toThrow();
  });
});

// The helper tests above do not prove the entrypoints call it: start the real processes (#167 review).
describe.each(['server.js', 'payment-server.js'])('%s in production', (entrypoint) => {
  it('exits 1 before serving when AUTH_JWT_SECRET is shorter than 32 bytes', () => {
    const result = spawnSync(process.execPath, [`src/${entrypoint}`], {
      cwd: new URL('..', import.meta.url),
      env: { PATH: process.env.PATH, NODE_ENV: 'production', AUTH_JWT_SECRET: 'short', DATABASE_URL: 'postgres://invalid:invalid@127.0.0.1:1/invalid' },
      encoding: 'utf8',
      timeout: 20000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('AUTH_JWT_SECRET must be at least 32');
  });
});

describe('password config (#158, Role D modes)', () => {
  const pepper = 'p'.repeat(32);
  const production = { NODE_ENV: 'production', AUTH_JWT_SECRET: 'j'.repeat(32) };
  const dual = { ...production, AUTH_PASSWORD_HASH_READ: 'dual', AUTH_PASSWORD_PEPPER: pepper };

  it('accepts the legacy default, dual with a pepper, and dual plus the bcrypt writer', () => {
    expect(() => assertPasswordConfigForProduction(production)).not.toThrow();
    expect(() => assertPasswordConfigForProduction({ ...production, AUTH_PASSWORD_HASH_READ: 'legacy', AUTH_PASSWORD_HASH_WRITE: 'scrypt' })).not.toThrow();
    expect(() => assertPasswordConfigForProduction(dual)).not.toThrow();
    expect(() => assertPasswordConfigForProduction({ ...dual, AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).not.toThrow();
  });

  it.each([
    ['dual without a pepper', { AUTH_PASSWORD_HASH_READ: 'dual' }],
    ['dual with a short pepper', { AUTH_PASSWORD_HASH_READ: 'dual', AUTH_PASSWORD_PEPPER: 'p'.repeat(31) }],
    ['bcrypt writer on the legacy reader', { AUTH_PASSWORD_PEPPER: pepper, AUTH_PASSWORD_HASH_WRITE: 'bcrypt' }],
    ['bcrypt writer with no pepper', { AUTH_PASSWORD_HASH_WRITE: 'bcrypt' }],
    ['write flag typo', { ...dual, AUTH_PASSWORD_HASH_WRITE: 'Bcrypt' }],
    ['read flag typo', { ...dual, AUTH_PASSWORD_HASH_READ: 'both' }],
    ['short pepper on the legacy reader', { AUTH_PASSWORD_PEPPER: 'short' }],
    ['example placeholder', { ...dual, AUTH_PASSWORD_PEPPER: 'replace-with-a-separate-random-pepper-of-32-bytes-or-more' }],
    ['pepper equal to the JWT secret', { ...dual, AUTH_PASSWORD_PEPPER: production.AUTH_JWT_SECRET }],
    ['pepper equal to the OTP pepper', { ...dual, AUTH_VERIFICATION_PEPPER: pepper }],
    ['pepper equal to the ticket secret', { ...dual, TICKET_LOOKUP_SECRET: pepper }],
  ])('refuses to boot with %s', (_name, extra) => {
    expect(() => assertPasswordConfigForProduction({ ...production, ...extra })).toThrow();
  });

  it('counts the pepper in UTF-8 bytes and does not enforce outside production', () => {
    expect(isPasswordPepperConfigured('é'.repeat(16))).toBe(true);
    expect(isPasswordPepperConfigured('é'.repeat(15))).toBe(false);
    expect(isPasswordPepperConfigured(undefined)).toBe(false);
    expect(() => assertPasswordConfigForProduction({ AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).not.toThrow();
  });

  it.each(['server.js'])('the real %s exits 1 in production with a dual reader and no pepper, and starts the guard with a valid config', (entry) => {
    const run = (env) => spawnSync(process.execPath, [`src/${entry}`], {
      cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 8000,
      env: { PATH: process.env.PATH, NODE_ENV: 'production', AUTH_JWT_SECRET: 'j'.repeat(32), DATABASE_URL: 'postgres://127.0.0.1:1/none', ...env },
    });
    const bad = run({ AUTH_PASSWORD_HASH_READ: 'dual' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/AUTH_PASSWORD_PEPPER/);
    expect(run({ AUTH_PASSWORD_HASH_READ: 'dual', AUTH_PASSWORD_PEPPER: 'replace-with-a-separate-random-pepper-of-32-bytes-or-more' }).stderr).toMatch(/placeholder/);
  });
});

describe('OTP/reset pepper is separate and fail-closed in production (#158)', () => {
  const base = { NODE_ENV: 'production', AUTH_JWT_SECRET: 'j'.repeat(32), AUTH_VERIFICATION_PEPPER: 'v'.repeat(32) };
  it('accepts a distinct 32-byte pepper and ignores non-production', () => {
    expect(() => assertVerificationPepperForProduction(base)).not.toThrow();
    expect(() => assertVerificationPepperForProduction({ NODE_ENV: 'development' })).not.toThrow();
  });
  it.each([
    ['missing', { AUTH_VERIFICATION_PEPPER: undefined }],
    ['empty', { AUTH_VERIFICATION_PEPPER: '' }],
    ['short', { AUTH_VERIFICATION_PEPPER: 'v'.repeat(31) }],
    ['placeholder', { AUTH_VERIFICATION_PEPPER: 'replace-with-a-separate-random-pepper-of-32-bytes-or-more' }],
    ['same as the JWT secret', { AUTH_VERIFICATION_PEPPER: 'j'.repeat(32) }],
    ['same as the password pepper', { AUTH_PASSWORD_PEPPER: 'v'.repeat(32) }],
    ['same as the ticket secret', { TICKET_LOOKUP_SECRET: 'v'.repeat(32) }],
  ])('refuses to boot with a %s value', (_name, extra) => {
    expect(() => assertVerificationPepperForProduction({ ...base, ...extra })).toThrow();
  });
});
