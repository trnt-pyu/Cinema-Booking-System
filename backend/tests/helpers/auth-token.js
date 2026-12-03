import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { JWT_AUDIENCE, JWT_ISSUER } from '../../src/config/auth.js';

export const fixtureUsers = new Map();
export const TEST_JWT_SECRET = 'test-only-jwt-secret-for-role-b';

/**
 * Ký access token HS256 cùng định dạng với auth.service.js (Role A) – chỉ dùng cho test.
 * Giữ đồng bộ để các test Role B/C/D dùng trực tiếp; thêm iss/aud như token thật.
 */
export function signTestToken(
<<<<<<< HEAD
  {
    userId = '99999999-9999-4999-8999-999999999999',
    role = 'admin',
    cinemaId = null,
    sessionId,
    authVersion,
  } = {},
=======
  { userId, role = 'admin', cinemaId = null } = {},
>>>>>>> feat/C-04-seat-hold
  { secret = TEST_JWT_SECRET, expiresInSeconds = 900 } = {},
) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const fixtureId = userId ?? crypto.randomUUID();
  if (!userId) fixtureUsers.set(fixtureId, { role, cinemaId });
  const payload = encode({
    userId: fixtureId,
    role,
    cinemaId,
<<<<<<< HEAD
    sessionId,
    ...(authVersion === undefined ? {} : { authVersion }),
=======
>>>>>>> feat/C-04-seat-hold
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  });
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function bearer(options, signOptions) {
  return `Bearer ${signTestToken(options, signOptions)}`;
}
