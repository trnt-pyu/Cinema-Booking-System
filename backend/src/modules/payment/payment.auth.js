import { authenticate } from '../../middleware/auth.middleware.js';
import { verifyGuestCheckoutToken } from './guest-checkout-token.js';

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

export function requirePaymentActor(req, res, next) {
  // An explicitly present but empty/malformed Authorization header is never Guest.
  if (Object.hasOwn(req.headers, 'authorization')) {
    const match = /^Bearer (\\S+)$/.exec(String(req.headers.authorization || ''));
    if (!match) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid access token.');
    return authenticate(req, res, () => {
      if (req.user.role !== 'customer') {
        return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may process payments.');
      }
      req.paymentActor = { type: 'customer', userId: req.user.userId };
      return next();
    });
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
  const claims = verifyGuestCheckoutToken(guestCheckoutToken, { secret: tokenSecret });
  if (!claims) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Guest checkout token is invalid or expired.');
  }
  req.paymentActor = { type: 'guest', bookingId: claims.bookingId };
  return next();
}

export function requirePaymentCustomer(req, res, next) {
  if (!Object.hasOwn(req.headers, 'authorization')) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Customer authentication is required.');
  }
  const match = /^Bearer (\\S+)$/.exec(String(req.headers.authorization || ''));
  if (!match) return sendError(res, 401, 'UNAUTHORIZED', 'Invalid access token.');
  return authenticate(req, res, () => {
    if (req.user.role !== 'customer') {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may view payment results.');
    }
    req.paymentActor = { type: 'customer', userId: req.user.userId };
    return next();
  });
}
