import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { parseCookies, requireTrustedOrigin } from './auth.cookie.js';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';
import { logger, safeErrorMetadata } from '../../config/security-logger.js';
import { createAccountExistsNoticeSender, createPasswordResetSender, createVerificationCodeSender } from '../notification/email.sender.js';

export const authRouter = Router();
authRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
authRouter.use(parseCookies);

// Opt-in Notification REST (D11): all three Auth mails go through the signed receiver, and a failed REST call is never
// retried over SMTP. Without it the legacy SMTP senders stay as before.
function mailSenders(notifications) {
  if (!notifications) {
    return {
      sendVerificationCode: createVerificationCodeSender(),
      sendAccountExistsNotice: createAccountExistsNoticeSender(),
      sendPasswordReset: createPasswordResetSender(),
    };
  }
  return {
    sendVerificationCode: ({ email, code, expiresAt, eventId }, context) => notifications.sendVerificationCode({ email, code, expiresAt, eventId }, context),
    sendAccountExistsNotice: ({ email, eventId }, context) => notifications.sendAccountExistsNotice({ email, eventId }, context),
    sendPasswordReset: ({ email, token, expiresAt, eventId }, context) => notifications.sendPasswordReset({ email, token, expiresAt, eventId }, context),
  };
}

export function getAuthService(req) {
  if (!req.app.locals.authService) {
    req.app.locals.authService = createAuthService(req.app.locals.db, {
      ...(req.app.locals.jwtSecret !== undefined ? { jwtSecret: req.app.locals.jwtSecret } : {}),
      ...mailSenders(req.app.locals.businessNotifications),
      onDeliveryFailure: (error) => logger.error({ event: 'verification_delivery_failed', ...safeErrorMetadata(error) }, 'verification email delivery failed'),
      onPasswordUpgradeFailure: (error) => logger.error({ event: 'password_hash_upgrade_failed', ...safeErrorMetadata(error) }, 'legacy password hash upgrade failed'),
      onPasswordResetDeliveryFailure: (error) => logger.error({ event: 'password_reset_delivery_failed', ...safeErrorMetadata(error) }, 'password reset email delivery failed'),
    });
  }
  return req.app.locals.authService;
}

authRouter.post('/register', (req, res) => createAuthController(getAuthService(req)).register(req, res));
authRouter.post('/login', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).login(req, res));
authRouter.post('/verify-email', (req, res) => createAuthController(getAuthService(req)).verifyEmail(req, res));
authRouter.post('/refresh', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).refresh(req, res));
authRouter.post('/logout', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).logout(req, res));

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

// Explicit per-route quota for the password reset endpoints (CodeQL js/missing-rate-limiting, #133 review).
// It runs in the route chain, before the controller and so before any scrypt or DB work. A fresh limiter (and
// store) is built per router, so app instances never share counters. The same IP quota also exists as a
// pre-parser edge guard in app.js: that guard counts every request, malformed or oversized ones included, and
// bounds memory (maxKeys). Both use the same limit, so a request that reaches here is counted in two separate
// buckets but the effective quota stays 5 (forgot) / 10 (reset) per 15 minutes per IP; the edge trips first.
function routeQuota({ limit, windowMs = FIFTEEN_MINUTES_MS }) {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: false,
    legacyHeaders: false,
    handler: (req, res) => {
      const seconds = Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - Date.now()) / 1000));
      res.set('Retry-After', String(seconds));
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null } });
    },
  });
}

// Mounted next to authRouter, once per app, so each app gets its own counters.
export function createPasswordResetRouter({ forgotPassword = {}, resetPassword = {} } = {}) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.post('/forgot-password', routeQuota({ limit: 5, ...forgotPassword }), (req, res) => createAuthController(getAuthService(req)).forgotPassword(req, res));
  router.post('/reset-password', routeQuota({ limit: 10, ...resetPassword }), (req, res) => createAuthController(getAuthService(req)).resetPassword(req, res));
  return router;
}
