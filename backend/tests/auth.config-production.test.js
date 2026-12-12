import { describe, expect, it } from 'vitest';
import { assertUserJwtSecretForProduction } from '../src/config/auth.js';

describe('assertUserJwtSecretForProduction', () => {
  it('rejects a missing or short secret in production', () => {
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production' })).toThrow(/32/);
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'x'.repeat(31) })).toThrow(/32/);
  });
  it('accepts 32 bytes in production and anything outside production', () => {
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'production', AUTH_JWT_SECRET: 'x'.repeat(32) })).not.toThrow();
    expect(() => assertUserJwtSecretForProduction({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertUserJwtSecretForProduction({})).not.toThrow();
  });
});
