import {
  isGuestCheckoutTokenSecretConfigured,
  verifyGuestCheckoutToken,
} from './guest-checkout-token.js';
import { verifyAccessToken } from '../../middleware/auth.middleware.js';
import { isUserJwtSecretConfigured } from '../../config/auth.js';

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

function getSecret(req) {
  return req.app?.locals?.jwtSecret ?? process.env.AUTH_JWT_SECRET ?? null;
}

export async function authenticatePaymentStateless(req, res, next) {
  const secret = getSecret(req);
  if (!isUserJwtSecretConfigured(secret)) {
    return sendError(res, 503, 'AUTH_NOT_CONFIGURED', 'Dịch vụ xác thực chưa được cấu hình.');
  }
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Thiếu access token hoặc token không hợp lệ.');
  }
  const user = await verifyAccessToken(token, secret);
  if (!user) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Access token không hợp lệ hoặc đã hết hạn.');
  }
  req.user = user;
  return next();
}

export function optionalAuthenticatePaymentStateless(req, res, next) {
  return req.headers.authorization === undefined
    ? next()
    : authenticatePaymentStateless(req, res, next);
}

export function requirePaymentActor(req, res, next) {
  if (req.headers.authorization !== undefined) {
    if (!req.user) return sendError(res, 401, 'UNAUTHORIZED', 'Customer authentication is required.');
    if (req.user.role !== 'customer') {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may process payments.');
    }
    req.paymentActor = {
      type: 'customer',
      userId: req.user.userId,
      authVersion: req.user.authVersion,
    };
    return next();
  }

  const guestCheckoutToken = req.get('X-Guest-Checkout-Token');
  if (!guestCheckoutToken) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Customer or guest checkout credentials are required.');
  }
  const tokenSecret = req.app.locals.bookingAccessTokenSecret
    || process.env.BOOKING_ACCESS_TOKEN_SECRET;
  if (!isGuestCheckoutTokenSecretConfigured(tokenSecret)) {
    return sendError(res, 503, 'GUEST_CHECKOUT_NOT_CONFIGURED', 'Guest checkout is not configured.');
  }
  const claims = verifyGuestCheckoutToken(guestCheckoutToken, { secret: tokenSecret });
  if (!claims) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Guest checkout token is invalid or expired.');
  }
  req.paymentActor = { type: 'guest', bookingId: claims.bookingId };
  return next();
}

export function requirePaymentCustomer(req, res, next) {
  if (!req.user) return sendError(res, 401, 'UNAUTHORIZED', 'Customer authentication is required.');
  if (req.user.role !== 'customer') {
    return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may view payment results.');
  }
  req.paymentActor = {
    type: 'customer',
    userId: req.user.userId,
    authVersion: req.user.authVersion,
  };
  return next();
}
