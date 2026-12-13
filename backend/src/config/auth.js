export const JWT_ISSUER = process.env.AUTH_JWT_ISSUER || 'cinema-booking';
export const JWT_AUDIENCE = process.env.AUTH_JWT_AUDIENCE || 'cinema-booking-api';
export const ACCESS_TOKEN_TTL_SECONDS = 900;

export function isUserJwtSecretConfigured(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32;
}

// Fail closed at boot in production; dev/CI keep the runtime AUTH_NOT_CONFIGURED path.
export function assertUserJwtSecretForProduction(env = process.env) {
  if (env.NODE_ENV === 'production' && !isUserJwtSecretConfigured(env.AUTH_JWT_SECRET)) {
    throw new Error('AUTH_JWT_SECRET must be at least 32 UTF-8 bytes in production');
  }
}

// #158 (Role D): the password pepper stays outside the database and is separate from the JWT, OTP and ticket keys.
export function isPasswordPepperConfigured(pepper) {
  return typeof pepper === 'string' && Buffer.byteLength(pepper, 'utf8') >= 32;
}

// Reader: `legacy` (default) verifies scrypt only and is for a database with no bcrypt row yet; `dual` reads scrypt and
// bcrypt and needs the pepper whether or not bcrypt writes are on. Writer: empty/`scrypt` or `bcrypt`, which needs `dual`.
// Anything else is a configuration error, so a typo can never silently pick a mode.
export function resolvePasswordConfig({ pepper, read, write } = {}) {
  const readMode = read === undefined || read === '' ? 'legacy' : read;
  const writeMode = write === undefined || write === '' ? 'scrypt' : write;
  const valid = ['legacy', 'dual'].includes(readMode)
    && ['scrypt', 'bcrypt'].includes(writeMode)
    && (writeMode !== 'bcrypt' || readMode === 'dual')
    && (readMode !== 'dual' || isPasswordPepperConfigured(pepper));
  return { valid, readMode, writeMode, pepper };
}

const PLACEHOLDER = /^replace-with/i;
// Production boot: refuse any invalid mode/pepper combination, a placeholder, and a pepper shared with another key.
export function assertPasswordConfigForProduction(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  const pepper = env.AUTH_PASSWORD_PEPPER || undefined;
  if (!resolvePasswordConfig({ pepper, read: env.AUTH_PASSWORD_HASH_READ, write: env.AUTH_PASSWORD_HASH_WRITE }).valid) {
    throw new Error('AUTH_PASSWORD_HASH_READ must be legacy or dual, AUTH_PASSWORD_HASH_WRITE must be scrypt or bcrypt (bcrypt needs dual), and dual needs AUTH_PASSWORD_PEPPER of at least 32 UTF-8 bytes');
  }
  if (pepper === undefined) return;
  if (!isPasswordPepperConfigured(pepper)) throw new Error('AUTH_PASSWORD_PEPPER must be at least 32 UTF-8 bytes in production');
  if (PLACEHOLDER.test(pepper)) throw new Error('AUTH_PASSWORD_PEPPER is still the example placeholder');
  const others = [env.AUTH_JWT_SECRET, env.AUTH_VERIFICATION_PEPPER, env.TICKET_LOOKUP_SECRET];
  if (others.some((other) => other !== undefined && other === pepper)) throw new Error('AUTH_PASSWORD_PEPPER must not reuse the JWT, OTP or ticket secret');
}

// Core hashes one-time codes and reset tokens with AUTH_VERIFICATION_PEPPER. Without its own value the code would fall back to
// the user JWT secret, which Payment also holds, so production refuses to boot (Core only; downstream services must not have it).
export function assertVerificationPepperForProduction(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  const pepper = env.AUTH_VERIFICATION_PEPPER;
  if (!pepper || Buffer.byteLength(pepper, 'utf8') < 32) throw new Error('AUTH_VERIFICATION_PEPPER must be set to at least 32 UTF-8 bytes in production');
  if (PLACEHOLDER.test(pepper)) throw new Error('AUTH_VERIFICATION_PEPPER is still the example placeholder');
  if ([env.AUTH_JWT_SECRET, env.AUTH_PASSWORD_PEPPER, env.TICKET_LOOKUP_SECRET].some((other) => other !== undefined && other === pepper)) {
    throw new Error('AUTH_VERIFICATION_PEPPER must not reuse the JWT, password or ticket secret');
  }
}
