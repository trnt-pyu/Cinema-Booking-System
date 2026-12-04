import { Router } from 'express';
import { requireInternalApiKey } from '../../security/internal-security.js';
import { internalRefundHandler } from './payment.refund.controller.js';

export const paymentRefundRouter = Router();

paymentRefundRouter.post(
  '/internal/v1/payments/refund',
  (req, res, next) => requireInternalApiKey(
    req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY,
  )(req, res, next),
  internalRefundHandler,
);
