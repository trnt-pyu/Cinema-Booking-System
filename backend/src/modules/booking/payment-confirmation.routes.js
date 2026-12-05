import { Router } from 'express';
import {
  paymentResultHandler,
  requireInternalSignature,
  requirePaymentInternalApiKey,
} from './payment-confirmation.controller.js';

export const paymentConfirmationRouter = Router();

paymentConfirmationRouter.patch(
  '/internal/v1/bookings/:id/payment-result',
  requirePaymentInternalApiKey,
  requireInternalSignature,
  paymentResultHandler,
);
