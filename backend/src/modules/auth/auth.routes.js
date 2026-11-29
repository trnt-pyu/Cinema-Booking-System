import { Router } from 'express';
import { requireTrustedOrigin } from './auth.cookie.js';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';
import { createVerificationCodeSender } from '../notification/email.sender.js';

export const authRouter = Router();
authRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

function getController(req) {
  if (!req.app.locals.authService) {
    req.app.locals.authService = createAuthService(req.app.locals.db, {
      ...(req.app.locals.jwtSecret !== undefined ? { jwtSecret: req.app.locals.jwtSecret } : {}),
      sendVerificationCode: createVerificationCodeSender(),
    });
  }
  return createAuthController(req.app.locals.authService);
}

authRouter.post('/register', (req, res) => getController(req).register(req, res));
authRouter.post('/login', requireTrustedOrigin, (req, res) => getController(req).login(req, res));
authRouter.post('/verify-email', (req, res) => getController(req).verifyEmail(req, res));
authRouter.post('/refresh', requireTrustedOrigin, (req, res) => getController(req).refresh(req, res));
authRouter.post('/logout', requireTrustedOrigin, (req, res) => getController(req).logout(req, res));
