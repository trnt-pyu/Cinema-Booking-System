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

/**
 * Xác minh chữ ký + iss/aud/exp của access token.
 * @returns {Promise<{ userId: string, role: string, cinemaId: string|null, authVersion: number, sessionId?: string } | null>}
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
    if (typeof payload.userId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.userId) || !['customer', 'staff', 'manager', 'admin'].includes(payload.role)) return null;
    if (payload.authVersion !== undefined && (!Number.isSafeInteger(payload.authVersion) || payload.authVersion < 0)) return null;
    if (
      payload.sessionId !== undefined
      && (
        typeof payload.sessionId !== 'string'
        || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.sessionId)
      )
    ) return null;
    return {
      userId: payload.userId,
      role: payload.role,
      cinemaId: payload.cinemaId ?? null,
      authVersion: payload.authVersion ?? 0,
      ...(payload.sessionId !== undefined ? { sessionId: payload.sessionId } : {}),
    };
  } catch {
    return null;
  }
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
  const match = /^Bearer (\S+)$/.exec(authHeader);
  if (!match) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Thiếu access token hoặc token không hợp lệ.');
  }

  const user = await verifyAccessToken(match[1], secret);
  if (!user) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  }

  const db = req.app?.locals?.db;
  if (!db) {
    return sendError(res, 503, 'AUTH_DATABASE_UNAVAILABLE', 'Không thể xác minh quyền tài khoản.');
  }
  try {
    const current = await db('users')
      .where({ id: user.userId })
      .first('role', 'authorization_version', 'email_verified');
    if (
      !current
      || current.role !== user.role
      || current.email_verified === false
      || (current.authorization_version ?? 0) !== user.authVersion
    ) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Quyền tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
    }
    if (user.sessionId) {
      const session = await db('refresh_sessions')
        .where({ id: user.sessionId, user_id: user.userId })
        .first('expires_at', 'revoked_at');
      if (
        !session
        || session.revoked_at
        || new Date(session.expires_at).getTime() <= Date.now()
      ) {
        return sendError(res, 401, 'UNAUTHORIZED', 'Phiên đăng nhập không còn hiệu lực.');
      }
    }
    if (['staff', 'manager'].includes(user.role)) {
      const assignments = await db('staff_assignments').where({ user_id: user.userId, role: user.role }).orderBy('cinema_id').select('cinema_id');
      user.cinemaIds = assignments.map((assignment) => assignment.cinema_id);
      // A single cinema is a safe default; null lets consumers handle multiple assignments.
      user.cinemaId = user.cinemaIds.length === 1 ? user.cinemaIds[0] : null;
    }
  } catch (error) {
    if (error?.code === '22P02' && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(user.userId))) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Access token không hợp lệ.');
    }
    return sendError(res, 503, 'AUTH_DATABASE_UNAVAILABLE', 'Không thể xác minh quyền tài khoản.');
  }
  req.user = user;
  return next();
}

// Guest is allowed only when Authorization is absent; invalid credentials never downgrade to Guest.
export function optionalAuthenticate(req, res, next) {
  return req.headers.authorization === undefined ? next() : authenticate(req, res, next);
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
    if (req.user.role === 'manager' && !(req.user.cinemaIds?.length || req.user.cinemaId)) {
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
