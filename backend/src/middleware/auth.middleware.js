import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

/**
 * JWT authentication & role-based authorization middleware.
 *
 * Xác minh access token HS256 do `auth.service.js` (Role A) phát hành:
 *   payload = { userId, role, cinemaId, exp }
 * Không bao giờ tin vào header do client tự gửi (x-user-role, x-cinema-id...).
 */

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

function getSecret(req) {
  return req.app?.locals?.jwtSecret || process.env.AUTH_JWT_SECRET || null;
}

/**
 * Xác minh chữ ký + hạn sử dụng của access token.
 * @returns {{ userId: string, role: string, cinemaId: string|null } | null}
 */
export function verifyAccessToken(token, secret) {
  if (!token || !secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;

  let decodedHeader;
  let decodedPayload;
  try {
    decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    decodedPayload = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (decodedHeader?.alg !== 'HS256') return null;

  const expected = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof decodedPayload.exp !== 'number' || decodedPayload.exp <= nowSeconds) return null;
  if (!decodedPayload.userId || !decodedPayload.role) return null;

  return {
    userId: decodedPayload.userId,
    role: decodedPayload.role,
    cinemaId: decodedPayload.cinemaId ?? null,
  };
}

/**
 * Bắt buộc request có `Authorization: Bearer <accessToken>` hợp lệ.
 * Gắn thông tin người dùng đã xác thực vào `req.user`.
 */
export function authenticate(req, res, next) {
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

  const user = verifyAccessToken(token, secret);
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
