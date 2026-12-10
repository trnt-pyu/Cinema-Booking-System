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
  (req, res, next) => {
    if (!req.app.locals.c10PaymentOwnershipEnabled) return next();
    return res.status(503).json({
      error: { code: 'CANCELLATION_PROTOCOL_REQUIRED', message: 'Legacy refund is disabled.', details: null },
    });
  },
  internalRefundHandler,
);
