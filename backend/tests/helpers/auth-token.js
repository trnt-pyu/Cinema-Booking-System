import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { JWT_AUDIENCE, JWT_ISSUER } from '../../src/config/auth.js';

export const fixtureUsers = new Map();
export const TEST_JWT_SECRET = 'test-only-jwt-secret-for-role-b';

const testUsers = new Map();
const testAssignments = new Map();

/**
 * Ký access token HS256 cùng định dạng với auth.service.js (Role A) – chỉ dùng cho test.
 * Giữ đồng bộ để các test Role B/C/D dùng trực tiếp; thêm iss/aud như token thật.
 */
export function signTestToken(
  claims = {},
  { secret = TEST_JWT_SECRET, expiresInSeconds = 900 } = {},
) {
  const role = claims.role || 'admin';
  const userId = claims.userId || crypto.randomUUID();
  const cinemaId = claims.cinemaId ?? null;
  const sessionId = claims.sessionId;
  const authVersion = claims.authVersion ?? 0;

  // Unit HTTP tests model A-07 live identity lookups without bypassing JWT validation.
  testUsers.set(userId, {
    id: userId,
    role,
    authorization_version: authVersion,
    email_verified: true,
  });
  if (['staff', 'manager'].includes(role)) {
    testAssignments.set(userId, cinemaId ? [{ user_id: userId, role, cinema_id: cinemaId }] : []);
  }

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const fixtureId = userId;
  fixtureUsers.set(fixtureId, { role, cinemaId });
  const payload = encode({
    userId: fixtureId,
    role,
    cinemaId,
    sessionId,
    authVersion,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  });
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function bearer(options, signOptions) {
  return `Bearer ${signTestToken(options, signOptions)}`;
}


/**
 * Knex-compatible, read-only account lookup for unit HTTP tests.
 * Roles come from signed test tokens, not request headers.
 */
export function authTestDatabase() {
  return (table) => ({
    where: (criteria = {}) => {
      if (table === 'users') {
        return { first: async () => testUsers.get(criteria.id) || null };
      }
      if (table === 'staff_assignments') {
        return {
          orderBy: () => ({
            select: async () => (testAssignments.get(criteria.user_id) || [])
              .filter((assignment) => !criteria.role || assignment.role === criteria.role)
              .map((assignment) => ({ cinema_id: assignment.cinema_id })),
          }),
        };
      }
      throw new Error(`Unexpected auth test database table: ${table}`);
    },
  });
}
