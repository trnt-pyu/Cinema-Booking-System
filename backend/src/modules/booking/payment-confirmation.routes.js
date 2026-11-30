import express, { Router } from 'express';
import {
  paymentResultHandler,
  requireInternalApiKey,
  requireInternalSignature,
} from './payment-confirmation.controller.js';

export const paymentConfirmationRouter = Router();

paymentConfirmationRouter.patch(
  '/internal/v1/bookings/:id/payment-result',
  express.raw({ type: 'application/json', limit: '100kb' }),
  requireInternalApiKey,
  requireInternalSignature,
  paymentResultHandler,
);
