import { Router } from 'express';
import {
  paymentResultHandler,
  requireInternalApiKey,
  requireInternalSignature,
} from './payment-confirmation.controller.js';

export const paymentConfirmationRouter = Router();

paymentConfirmationRouter.patch(
  '/internal/v1/bookings/:id/payment-result',
  requireInternalApiKey,
  requireInternalSignature,
  paymentResultHandler,
);
