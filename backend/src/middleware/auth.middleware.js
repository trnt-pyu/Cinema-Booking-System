import { jwtVerify } from 'jose';
import { TextEncoder } from 'node:util';
import { JWT_AUDIENCE, JWT_ISSUER } from '../config/auth.js';

/**
 * JWT authentication & role-based authorization middleware.
 *
 * Xác minh access token HS256 do `auth.service.js` (Role A) phát hành bằng `jose`:
 *   payload = { userId, role, cinemaId, iss, aud, exp }
 * Kiểm tra chữ ký, thuật toán, iss, aud và exp. Không bao giờ tin vào header do
 * client tự gửi (x-user-role, x-cinema-id...).
 */

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

function getSecret(req) {
  return req.app?.locals?.jwtSecret || process.env.AUTH_JWT_SECRET || null;
}

export class AuthError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Xác minh chữ ký + iss/aud/exp của access token.
 * @returns {Promise<{ userId: string, role: string, cinemaId: string|null } | null>}
 */
export async function verifyAccessToken(token, secret) {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ['HS256'],
      requiredClaims: ['exp'],
    });
    if (!payload.userId || !payload.role) return null;
    const user = {
      userId: payload.userId,
      role: payload.role,
      cinemaId: payload.cinemaId ?? null,
    };
    if (Object.hasOwn(payload, 'authorizationVersion')) {
      user.authorizationVersion = Number(payload.authorizationVersion);
    }
    if (payload.sessionId) {
      user.sessionId = payload.sessionId;
    }
    return user;
  } catch {
    return null;
  }
}

export async function authenticateOptionalBearer(req, allowedRoles) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;

  const [scheme, token] = String(authHeader).split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Thiếu access token hoặc token không hợp lệ.');
  }
  const secret = getSecret(req);
  if (!secret) {
    throw new AuthError(503, 'AUTH_NOT_CONFIGURED', 'Dịch vụ xác thực chưa được cấu hình.');
  }
  const claims = await verifyAccessToken(token, secret);
  if (!claims || !allowedRoles.includes(claims.role)) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  }

  const db = req.app?.locals?.db;
  if (!db) {
    throw new AuthError(503, 'AUTHORIZATION_UNAVAILABLE', 'Dịch vụ xác thực chưa sẵn sàng.');
  }
  if (
    claims.sessionId
    && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      claims.sessionId,
    )
  ) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ.');
  }
  let currentUser;
  let currentSession;
  try {
    currentUser = await db('users')
      .where({ id: claims.userId })
      .first(['id', 'role', 'email_verified', 'authorization_version']);
    if (claims.sessionId) {
      currentSession = await db('refresh_sessions')
        .where({ id: claims.sessionId, user_id: claims.userId })
        .first(['id', 'expires_at', 'revoked_at']);
    }
  } catch {
    console.error('AUTHORIZATION_LOOKUP_ERROR');
    throw new AuthError(
      503,
      'AUTHORIZATION_UNAVAILABLE',
      'Không thể xác minh quyền truy cập hiện tại.',
    );
  }
  if (
    !currentUser
    || !currentUser.email_verified
    || !allowedRoles.includes(currentUser.role)
    || currentUser.role !== claims.role
    || Number(currentUser.authorization_version || 0)
      !== Number(claims.authorizationVersion ?? 0)
  ) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Access token không còn được cấp quyền truy cập.');
  }
  if (
    claims.sessionId
    && (
      !currentSession
      || currentSession.revoked_at
      || new Date(currentSession.expires_at).getTime() <= Date.now()
    )
  ) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.');
  }

  return {
    userId: currentUser.id,
    role: currentUser.role,
    cinemaId: claims.cinemaId ?? null,
  };
}

/**
 * Bắt buộc request có `Authorization: Bearer <accessToken>` hợp lệ.
 * Gắn thông tin người dùng đã xác thực vào `req.user`.
 */
export async function authenticate(req, res, next) {
  const secret = getSecret(req);
  if (!secret) {
    const logError = req.log?.error ? req.log.error.bind(req.log) : console.error;
    logError('AUTH_JWT_SECRET is not configured; rejecting protected request.');
    return sendError(res, 503, 'AUTH_NOT_CONFIGURED', 'Dịch vụ xác thực chưa được cấu hình.');
  }

  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Thiếu access token hoặc token không hợp lệ.');
  }

  const user = await verifyAccessToken(token, secret);
  if (!user) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  }

  req.user = user;
  return next();
}

/**
 * Chỉ cho phép các vai trò được liệt kê. Phải dùng sau `authenticate`.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập.');
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Vai trò của bạn không có quyền thực hiện thao tác này.');
    }
    if (req.user.role === 'manager' && !req.user.cinemaId) {
      return sendError(
        res,
        403,
        'FORBIDDEN_CINEMA_SCOPE',
        'Tài khoản quản lý chưa được phân công cụm rạp.',
      );
    }
    return next();
  };
}
