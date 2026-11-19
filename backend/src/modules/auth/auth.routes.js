import { Router } from 'express';
import { createAuthController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';

export const authRouter = Router();

function getController(req) {
  const service = req.app.locals.authService || createAuthService(req.app.locals.db);
  return createAuthController(service);
}

authRouter.post('/register', (req, res) => getController(req).register(req, res));
authRouter.post('/login', (req, res) => getController(req).login(req, res));
authRouter.post('/verify-email', (req, res) => getController(req).verifyEmail(req, res));
authRouter.post('/refresh', (req, res) => getController(req).refresh(req, res));
authRouter.post('/logout', (req, res) => getController(req).logout(req, res));
