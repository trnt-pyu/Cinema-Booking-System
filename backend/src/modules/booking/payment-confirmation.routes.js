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
  '/internal/v1/bookings/:id/payment-result',
  requirePaymentInternalApiKey,
  readPaymentResultBytes,
  requireInternalSignature,
  parsePaymentResultJson,
  paymentResultHandler,
);

paymentConfirmationRouter.post(
  '/internal/v1/bookings/:id/payment-access',
  requirePaymentInternalApiKey,
  readPaymentResultBytes,
  requireInternalSignature,
  parsePaymentResultJson,
  paymentAccessHandler,
);
