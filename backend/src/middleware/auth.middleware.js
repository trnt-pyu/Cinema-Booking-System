import { jwtVerify } from 'jose';
import { TextEncoder } from 'node:util';
import { JWT_AUDIENCE, JWT_ISSUER } from '../config/auth.js';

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
    if (
      Object.hasOwn(payload, 'authVersion')
      && (!Number.isSafeInteger(payload.authVersion) || payload.authVersion < 0)
    ) return null;
    return {
      userId: payload.userId,
      role: payload.role,
      cinemaId: payload.cinemaId ?? null,
      ...(Object.hasOwn(payload, 'authVersion') ? { authVersion: payload.authVersion } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Compatibility bridge until A-07 is integrated into main. It validates the
 * current account and, when the A-07 column exists, requires its authVersion
 * claim. After A-07 merges this must be replaced with its shared middleware.
 */
export async function authenticateOptionalBearer(req, allowedRoles) {
  if (req.headers.authorization === undefined) return null;
  const authHeader = String(req.headers.authorization);
  const match = /^Bearer (\S+)$/.exec(authHeader);
  if (!match) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Thiếu access token hoặc token không hợp lệ.');
  }
  const secret = getSecret(req);
  if (!secret) {
    throw new AuthError(503, 'AUTH_NOT_CONFIGURED', 'Dịch vụ xác thực chưa được cấu hình.');
  }

  const claims = await verifyAccessToken(match[1], secret);
  if (!claims || !allowedRoles.includes(claims.role)) {
    throw new AuthError(401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  }

  const db = req.app?.locals?.db;
  if (!db) {
    throw new AuthError(503, 'AUTHORIZATION_UNAVAILABLE', 'Dịch vụ xác thực chưa sẵn sàng.');
  }

  try {
    const hasAuthorizationVersion = await db.schema.hasColumn('users', 'authorization_version');
    if (hasAuthorizationVersion && claims.authVersion === undefined) {
      throw new AuthError(401, 'UNAUTHORIZED', 'Access token không chứa phiên bản quyền hiện tại.');
    }
    if (!hasAuthorizationVersion && claims.authVersion !== undefined) {
      throw new AuthError(503, 'AUTHORIZATION_UNAVAILABLE', 'A-07 authorization schema is not integrated.');
    }

    const columns = ['id', 'role', 'email_verified'];
    if (hasAuthorizationVersion) columns.push('authorization_version');
    const currentUser = await db('users').where({ id: claims.userId }).first(columns);
    if (
      !currentUser
      || !currentUser.email_verified
      || !allowedRoles.includes(currentUser.role)
      || currentUser.role !== claims.role
      || (
        hasAuthorizationVersion
        && Number(currentUser.authorization_version) !== claims.authVersion
      )
    ) {
      throw new AuthError(401, 'UNAUTHORIZED', 'Access token không còn được cấp quyền truy cập.');
    }

    return {
      userId: currentUser.id,
      role: currentUser.role,
      cinemaId: claims.cinemaId ?? null,
    };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    console.error('AUTHORIZATION_LOOKUP_ERROR');
    throw new AuthError(503, 'AUTHORIZATION_UNAVAILABLE', 'Không thể xác minh quyền truy cập hiện tại.');
  }
}

export async function optionalAuthenticate(req, res, next) {
  try {
    const user = await authenticateOptionalBearer(req, ['customer', 'staff', 'manager', 'admin']);
    if (user) req.user = user;
    return next();
  } catch (error) {
    if (error instanceof AuthError) {
      return sendError(res, error.status, error.code, error.message);
    }
    return sendError(res, 503, 'AUTHORIZATION_UNAVAILABLE', 'Không thể xác minh quyền truy cập hiện tại.');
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
  if (!user) return sendError(res, 401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  req.user = user;
  return next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return sendError(res, 401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập.');
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Vai trò của bạn không có quyền thực hiện thao tác này.');
    }
    if (req.user.role === 'manager' && !req.user.cinemaId) {
      return sendError(res, 403, 'FORBIDDEN_CINEMA_SCOPE', 'Tài khoản quản lý chưa được phân công cụm rạp.');
    }
    return next();
  };
}
