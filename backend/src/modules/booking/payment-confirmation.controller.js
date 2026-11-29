import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { applyPaymentResult, PaymentConfirmationError } from './payment-confirmation.service.js';

const paymentResultSchema = z.object({
  paymentId: z.uuid(),
  providerReference: z.string().min(1).max(255),
  status: z.enum(['succeeded', 'failed']),
  amountVnd: z.number().int().nonnegative(),
  paidAt: z.iso.datetime({ offset: true }).nullable(),
});

function sendError(res, status, code, message, details = null) {
  return res.status(status).json({ error: { code, message, details } });
}

export function requireInternalApiKey(req, res, next) {
  const configuredKey = req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY;
  if (!configuredKey) {
    return sendError(res, 503, 'INTERNAL_AUTH_NOT_CONFIGURED', 'Internal authentication is not configured.');
  }

  const suppliedKey = req.get('X-Internal-Api-Key') || '';
  const configured = Buffer.from(configuredKey, 'utf8');
  const supplied = Buffer.from(suppliedKey, 'utf8');
  if (configured.length !== supplied.length || !configured.length) {
    return sendError(res, 401, 'UNAUTHORIZED_INTERNAL_REQUEST', 'Internal authentication failed.');
  }

  if (!timingSafeEqual(configured, supplied)) {
    return sendError(res, 401, 'UNAUTHORIZED_INTERNAL_REQUEST', 'Internal authentication failed.');
  }
  return next();
}

export async function paymentResultHandler(req, res) {
  const bookingId = z.uuid().safeParse(req.params.id);
  const parsed = paymentResultSchema.safeParse(req.body);
  if (!bookingId.success || !parsed.success) {
    const details = [
      ...(!bookingId.success ? [{ field: 'id', message: 'Must be a UUID.' }] : []),
      ...(parsed.error?.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })) || []),
    ];
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid payment result.', details);
  }

  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Booking service is unavailable.');
  }

  try {
    const data = await database.transaction((trx) => applyPaymentResult(trx, {
      bookingId: bookingId.data,
      ...parsed.data,
    }));
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof PaymentConfirmationError) {
      return sendError(res, error.status, error.code, error.message);
    }
    console.error('Payment result processing failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment result could not be processed.');
  }
}
