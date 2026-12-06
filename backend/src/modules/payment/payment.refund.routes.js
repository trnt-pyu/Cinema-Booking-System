import { requireServiceToken } from '../../security/service-token.middleware.js';
import { SERVICE_SCOPES } from '../../security/service-token.js';
import { Router } from 'express';
import { requireInternalApiKey } from '../../security/internal-security.js';
import { internalRefundHandler } from './payment.refund.controller.js';

export const paymentRefundRouter = Router();

paymentRefundRouter.post(
  '/payments/refund',
  (req, res, next) => requireInternalApiKey(
    req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY,
  )(req, res, next),
  requireServiceToken(SERVICE_SCOPES.refund),
  internalRefundHandler,
);
