import { z } from 'zod';
import {
  getPaymentResult,
  PaymentServiceError,
  processSimulatedPayment,
} from './payment.service.js';
import { AuthError } from '../../middleware/auth.middleware.js';
import { ensureLivePaymentAuthorization } from './payment.auth.js';

const processPaymentSchema = z.object({
  bookingId: z.uuid(),
  paymentMethod: z.literal('simulator_card'),
  simulateOutcome: z.enum(['succeeded', 'failed']).default('succeeded'),
});

function simulatorEnabled(req) {
  if (typeof req.app.locals.paymentSimulatorEnabled === 'boolean') {
    return req.app.locals.paymentSimulatorEnabled;
  }
  if (process.env.PAYMENT_SIMULATOR_ENABLED === 'true') return true;
  if (process.env.PAYMENT_SIMULATOR_ENABLED === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

function sendError(res, status, code, message, details = null) {
  return res.status(status).json({ error: { code, message, details } });
}

function handleError(_req, res, error) {
  if (error instanceof AuthError) {
    return sendError(res, error.status, error.code, error.message);
  }
  if (error instanceof PaymentServiceError) {
    return sendError(res, error.status, error.code, error.message);
  }
  console.error('Payment request failed:', error?.name || 'INTERNAL_SERVER_ERROR');
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment request could not be processed.');
}

export async function processPaymentHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!simulatorEnabled(req)) {
    return sendError(res, 404, 'SIMULATOR_DISABLED', 'Payment simulator is disabled.');
  }
  const idempotencyKey = z.uuid().safeParse(req.get('Idempotency-Key'));
  const parsed = processPaymentSchema.safeParse(req.body);
  if (!idempotencyKey.success || !parsed.success) {
    const details = [
      ...(!idempotencyKey.success
        ? [{ field: 'Idempotency-Key', message: 'A UUID idempotency key is required.' }]
        : []),
      ...(parsed.error?.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })) || []),
    ];
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid payment request.', details);
  }

  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'PAYMENT_UNAVAILABLE', 'Payment service is unavailable.');
  }
  try {
    await ensureLivePaymentAuthorization(req);
    const result = await processSimulatedPayment(database, {
      ...parsed.data,
      idempotencyKey: idempotencyKey.data,
      actor: req.paymentActor,
      coreClient: req.app.locals.coreClient,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(req, res, error);
  }
}

export async function getPaymentResultHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const bookingId = z.uuid().safeParse(req.params.bookingId);
  if (!bookingId.success) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid booking ID.', [
      { field: 'bookingId', message: 'Must be a UUID.' },
    ]);
  }
  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'PAYMENT_UNAVAILABLE', 'Payment service is unavailable.');
  }
  try {
    await ensureLivePaymentAuthorization(req);
    const result = await getPaymentResult(database, {
      bookingId: bookingId.data,
      userId: req.paymentActor.userId,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(req, res, error);
  }
}
