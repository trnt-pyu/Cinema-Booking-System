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

// #158: the password pepper stays outside the database and is separate from the JWT, OTP and ticket keys.
export function isPasswordPepperConfigured(pepper) {
  return typeof pepper === 'string' && Buffer.byteLength(pepper, 'utf8') >= 32;
}

// Production boot: a configured-but-short pepper, or bcrypt writes without a pepper, is a configuration error.
export function assertPasswordConfigForProduction(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  const pepper = env.AUTH_PASSWORD_PEPPER;
  if (pepper !== undefined && pepper !== '' && !isPasswordPepperConfigured(pepper)) {
    throw new Error('AUTH_PASSWORD_PEPPER must be at least 32 UTF-8 bytes in production');
  }
  if (env.AUTH_PASSWORD_HASH_WRITE === 'bcrypt' && !isPasswordPepperConfigured(pepper)) {
    throw new Error('AUTH_PASSWORD_HASH_WRITE=bcrypt requires AUTH_PASSWORD_PEPPER of at least 32 UTF-8 bytes');
  }
}
