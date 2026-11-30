import { jwtVerify } from 'jose';
import { TextEncoder } from 'node:util';
import { JWT_AUDIENCE, JWT_ISSUER } from '../config/auth.js';

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

function getSecret(req) {
  return req.app?.locals?.jwtSecret || process.env.AUTH_JWT_SECRET || null;
}

/**
 * Verify token integrity and claims only. The shared live authorization policy
 * (including authorization_version) is supplied by A-07 when integrated.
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
    return {
      userId: payload.userId,
      role: payload.role,
      cinemaId: payload.cinemaId ?? null,
    };
  } catch {
    return null;
  }
}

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
 * Optional auth for public Guest / authenticated Customer endpoints.
 * Guest is allowed only when Authorization is truly absent. An empty,
 * malformed, expired, or otherwise invalid credential must not downgrade.
 *
 * Live authorization_version checks are intentionally owned by A-07's
 * shared optionalAuthenticate middleware. This C-04 helper is temporary
 * compatibility only for the current main baseline and MUST be replaced
 * when A-07 is integrated.
 */
export function optionalAuthenticate(req, res, next) {
  return req.headers.authorization === undefined ? next() : authenticate(req, res, next);
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập.');
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Vai trò của bạn không có quyền thực hiện thao tác này.');
    }
    if (req.user.role === 'manager' && !req.user.cinemaId) {
      return sendError(res, 403, 'FORBIDDEN_CINEMA_SCOPE', 'Tài khoản quản lý chưa được phân công cụm rạp.');
    }
    return next();
  };
}
