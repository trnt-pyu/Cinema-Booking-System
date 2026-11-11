import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const authRouter = Router();

authRouter.post('/register', notImplemented('auth'));
authRouter.post('/login', notImplemented('auth'));
