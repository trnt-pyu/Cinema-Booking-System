import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

export const TEST_JWT_SECRET = 'test-only-jwt-secret-for-role-b';

/**
 * Ký access token HS256 cùng định dạng với auth.service.js (Role A) – chỉ dùng cho test.
 */
export function signTestToken(
  { userId = '99999999-9999-4999-8999-999999999999', role = 'admin', cinemaId = null } = {},
  { secret = TEST_JWT_SECRET, expiresInSeconds = 900 } = {},
) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    userId,
    role,
    cinemaId,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  });
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function bearer(options, signOptions) {
  return `Bearer ${signTestToken(options, signOptions)}`;
}
