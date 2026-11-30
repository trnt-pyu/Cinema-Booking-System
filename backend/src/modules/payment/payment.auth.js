import { verifyGuestCheckoutToken } from './guest-checkout-token.js';

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message, details: null } });
}

/**
 * This middleware runs after A-07 optionalAuthenticate. Authenticated requests
 * therefore use the shared live role/authVersion policy; Guest checkout is
 * possible only when Authorization was completely absent.
 */
export function requirePaymentActor(req, res, next) {
  if (req.headers.authorization !== undefined) {
    if (!req.user) return sendError(res, 401, 'UNAUTHORIZED', 'Customer authentication is required.');
    if (req.user.role !== 'customer') {
      return sendError(res, 403, 'FORBIDDEN_ROLE', 'Only customers may process payments.');
    }
    req.paymentActor = { type: 'customer', userId: req.user.userId };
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
  req.paymentActor = { type: 'customer', userId: req.user.userId };
  return next();
}
