import { Router } from 'express';
import { requireTrustedOrigin } from './auth.cookie.js';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';
import { logger, safeErrorMetadata } from '../../config/security-logger.js';
import { createAccountExistsNoticeSender, createPasswordResetSender, createVerificationCodeSender } from '../notification/email.sender.js';

export const authRouter = Router();
authRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

export function getAuthService(req) {
  if (!req.app.locals.authService) {
    req.app.locals.authService = createAuthService(req.app.locals.db, {
      ...(req.app.locals.jwtSecret !== undefined ? { jwtSecret: req.app.locals.jwtSecret } : {}),
      sendVerificationCode: createVerificationCodeSender(),
      sendAccountExistsNotice: createAccountExistsNoticeSender(),
      sendPasswordReset: createPasswordResetSender(),
      onDeliveryFailure: (error) => logger.error({ event: 'verification_delivery_failed', ...safeErrorMetadata(error) }, 'verification email delivery failed'),
      onPasswordResetDeliveryFailure: (error) => logger.error({ event: 'password_reset_delivery_failed', ...safeErrorMetadata(error) }, 'password reset email delivery failed'),
    });
  }
  return req.app.locals.authService;
}

authRouter.post('/register', (req, res) => createAuthController(getAuthService(req)).register(req, res));
authRouter.post('/forgot-password', (req, res) => createAuthController(getAuthService(req)).forgotPassword(req, res));
authRouter.post('/reset-password', (req, res) => createAuthController(getAuthService(req)).resetPassword(req, res));
authRouter.post('/login', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).login(req, res));
authRouter.post('/verify-email', (req, res) => createAuthController(getAuthService(req)).verifyEmail(req, res));
authRouter.post('/refresh', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).refresh(req, res));
authRouter.post('/logout', requireTrustedOrigin, (req, res) => createAuthController(getAuthService(req)).logout(req, res));
