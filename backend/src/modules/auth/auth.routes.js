import { Router } from 'express';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';
import { createVerificationCodeSender } from '../notification/email.sender.js';

export const authRouter = Router();

function getController(req) {
  if (!req.app.locals.authService) {
    req.app.locals.authService = createAuthService(req.app.locals.db, {
      sendVerificationCode: createVerificationCodeSender(),
    });
  }
  return createAuthController(req.app.locals.authService);
}

authRouter.post('/register', (req, res) => getController(req).register(req, res));
authRouter.post('/login', (req, res) => getController(req).login(req, res));
authRouter.post('/verify-email', (req, res) => getController(req).verifyEmail(req, res));
authRouter.post('/refresh', (req, res) => getController(req).refresh(req, res));
authRouter.post('/logout', (req, res) => getController(req).logout(req, res));
