import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/auth.middleware.js';
import {
  getPaymentResultHandler,
  processPaymentHandler,
} from './payment.controller.js';
import {
  requirePaymentActor,
  requirePaymentCustomer,
} from './payment.auth.js';

export const paymentRouter = Router();

paymentRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

paymentRouter.post('/payments/process', optionalAuthenticate, requirePaymentActor, processPaymentHandler);
paymentRouter.get('/payments/:bookingId', authenticate, requirePaymentCustomer, getPaymentResultHandler);
