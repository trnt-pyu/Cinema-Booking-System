import { requireServiceToken } from '../../security/service-token.middleware.js';
import { SERVICE_SCOPES } from '../../security/service-token.js';
import { Router } from 'express';
import {
  paymentResultHandler,
  paymentAccessHandler,
  parsePaymentResultJson,
  readPaymentResultBytes,
  requireInternalSignature,
  requirePaymentInternalApiKey,
} from './payment-confirmation.controller.js';

export const paymentConfirmationRouter = Router();

paymentConfirmationRouter.patch(
  '/bookings/:id/payment-result',
  requirePaymentInternalApiKey,
  readPaymentResultBytes,
  requireServiceToken(SERVICE_SCOPES.paymentResult),
  requireInternalSignature,
  parsePaymentResultJson,
  paymentResultHandler,
);

paymentConfirmationRouter.post(
  '/bookings/:id/payment-access',
  requirePaymentInternalApiKey,
  readPaymentResultBytes,
  requireServiceToken(SERVICE_SCOPES.paymentAccess),
  requireInternalSignature,
  parsePaymentResultJson,
  paymentAccessHandler,
);
