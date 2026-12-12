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
