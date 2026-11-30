import {
  AuthError,
  authenticateOptionalBearer,
  verifyAccessToken,
} from '../../middleware/auth.middleware.js';
import { verifyGuestCheckoutToken } from './guest-checkout-token.js';

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

export async function requirePaymentActor(req, res, next) {
  const hasAuthorization = Object.prototype.hasOwnProperty.call(req.headers, 'authorization');
  if (hasAuthorization) {
    const authorization = req.headers.authorization ?? '';
    const match = /^Bearer ([^\s]+)$/.exec(authorization);
    if (!match) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid access token.');

    const secret = req.app.locals.jwtSecret || process.env.AUTH_JWT_SECRET;
    if (!secret) {
      return sendError(res, 503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured.');
    }
    const user = await verifyAccessToken(match[1], secret);
    if (!user) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired access token.');
    if (user.role !== 'customer') {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may process payments.');
    }
    req.paymentActor = { type: 'customer', userId: user.userId };
    return next();
  }

  const guestCheckoutToken = req.get('X-Guest-Checkout-Token');
  if (!guestCheckoutToken) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Customer or guest checkout credentials are required.');
  }
  const tokenSecret = req.app.locals.bookingAccessTokenSecret
    || process.env.BOOKING_ACCESS_TOKEN_SECRET;
  if (!tokenSecret) {
    return sendError(res, 503, 'GUEST_CHECKOUT_NOT_CONFIGURED', 'Guest checkout is not configured.');
  }
  const claims = verifyGuestCheckoutToken(guestCheckoutToken, {
    secret: tokenSecret,
  });
  if (!claims) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Guest checkout token is invalid or expired.');
  }
  req.paymentActor = { type: 'guest', bookingId: claims.bookingId };
  return next();
}

export async function requirePaymentCustomer(req, res, next) {
  const authorization = req.get('Authorization');
  if (!authorization) return sendError(res, 401, 'UNAUTHORIZED', 'Customer authentication is required.');

  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid access token.');

  const secret = req.app.locals.jwtSecret || process.env.AUTH_JWT_SECRET;
  if (!secret) {
    return sendError(res, 503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured.');
  }
  const user = await verifyAccessToken(match[1], secret);
  if (!user) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired access token.');
  if (user.role !== 'customer') {
    return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may view payment results.');
  }
  req.paymentActor = { type: 'customer', userId: user.userId };
  return next();
}

export async function ensureLivePaymentAuthorization(req) {
  if (req.paymentActor?.type !== 'customer') return req.paymentActor;
  try {
    const liveUser = await authenticateOptionalBearer(req, ['customer']);
    req.paymentActor = { type: 'customer', userId: liveUser.userId };
    return req.paymentActor;
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(
      503,
      'AUTHORIZATION_UNAVAILABLE',
      'Authorization could not be verified.',
    );
  }
}
