import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { assertPasswordConfigForProduction, assertUserJwtSecretForProduction, isPasswordPepperConfigured } from '../src/config/auth.js';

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

describe('password pepper config (#158)', () => {
  const pepper = 'p'.repeat(32);
  const production = { NODE_ENV: 'production' };

  it('accepts no pepper while bcrypt writes are off, and a 32-byte pepper with them on', () => {
    expect(() => assertPasswordConfigForProduction(production)).not.toThrow();
    expect(() => assertPasswordConfigForProduction({ ...production, AUTH_PASSWORD_PEPPER: pepper, AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).not.toThrow();
  });

  it('refuses to boot with a short pepper, or with bcrypt writes and no valid pepper', () => {
    expect(() => assertPasswordConfigForProduction({ ...production, AUTH_PASSWORD_PEPPER: 'p'.repeat(31) })).toThrow(/at least 32/);
    expect(() => assertPasswordConfigForProduction({ ...production, AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).toThrow(/requires AUTH_PASSWORD_PEPPER/);
    expect(() => assertPasswordConfigForProduction({ ...production, AUTH_PASSWORD_HASH_WRITE: 'bcrypt', AUTH_PASSWORD_PEPPER: 'short' })).toThrow(/at least 32/);
  });

  it('counts the pepper in UTF-8 bytes and does not enforce outside production', () => {
    expect(isPasswordPepperConfigured('é'.repeat(16))).toBe(true);
    expect(isPasswordPepperConfigured('é'.repeat(15))).toBe(false);
    expect(isPasswordPepperConfigured(undefined)).toBe(false);
    expect(() => assertPasswordConfigForProduction({ AUTH_PASSWORD_HASH_WRITE: 'bcrypt' })).not.toThrow();
  });
});
