export const JWT_ISSUER = process.env.AUTH_JWT_ISSUER || 'cinema-booking';
export const JWT_AUDIENCE = process.env.AUTH_JWT_AUDIENCE || 'cinema-booking-api';
export const ACCESS_TOKEN_TTL_SECONDS = 900;

export function isUserJwtSecretConfigured(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32;
}
