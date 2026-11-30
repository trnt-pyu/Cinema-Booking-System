import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { applyPaymentResult, PaymentConfirmationError } from './payment-confirmation.service.js';
import {
  consumeSignedEvent,
  InternalSecurityError,
  requireInternalApiKey,
  verifySignedEvent,
} from '../../security/internal-security.js';

const paymentResultSchema = z.object({
  paymentId: z.uuid(),
  providerReference: z.string().min(1).max(255),
  status: z.enum(['succeeded', 'failed']),
  amountVnd: z.number().int().nonnegative(),
  paidAt: z.iso.datetime({ offset: true }).nullable(),
});

function sendError(res, status, code, message, details = null) {
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({ error: { code, message, details } });
}

export function requirePaymentInternalApiKey(req, res, next) {
  return requireInternalApiKey(
    req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY,
  )(req, res, next);
}

export function requireInternalSignature(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const secret = req.app.locals.internalHmacSecret || process.env.INTERNAL_HMAC_SECRET;
  try {
    const event = verifySignedEvent({
      secret,
      source: req.get('X-Internal-Source'),
      eventId: req.get('X-Internal-Event-Id'),
      timestamp: req.get('X-Internal-Timestamp'),
      signature: req.get('X-Internal-Signature'),
      method: req.method,
      path: req.path,
      rawBody: req.rawBody || Buffer.alloc(0),
    });
    if (event.source !== 'payment-service') {
      return sendError(res, 401, 'INVALID_INTERNAL_SOURCE', 'Internal event source is invalid.');
    }
    req.verifiedInternalEvent = event;
    return next();
  } catch (error) {
    if (error instanceof InternalSecurityError) {
      return sendError(res, error.status, error.code, 'Internal event verification failed.');
    }
    return sendError(res, 503, 'INTERNAL_AUTH_UNAVAILABLE', 'Internal event verification is unavailable.');
  }
}

export async function paymentResultHandler(req, res) {
  res.set('Cache-Control', 'no-store');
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
  if (
    !req.verifiedInternalEvent
    || req.verifiedInternalEvent.eventId.toLowerCase() !== parsed.data.paymentId.toLowerCase()
  ) {
    return sendError(res, 409, 'PAYMENT_EVENT_ID_MISMATCH', 'Event ID must match the persisted Payment ID.');
  }

  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Booking service is unavailable.');
  }

  try {
    const result = await consumeSignedEvent(database, req.verifiedInternalEvent, async (trx) => {
      const response = await applyPaymentResult(trx, {
        bookingId: bookingId.data,
        ...parsed.data,
      });
      return {
        bookingId: response.bookingId,
        status: response.status,
        ticketsIssued: response.ticketsIssued,
        ...(response.confirmedBooking ? { confirmedBooking: response.confirmedBooking } : {}),
      };
    });

    if (result.duplicate) {
      const booking = await database('bookings')
        .where({ id: bookingId.data })
        .first(['status']);
      const expectedStatus = parsed.data.status === 'succeeded' ? 'confirmed' : 'cancelled';
      if (!booking || booking.status !== expectedStatus) {
        return sendError(res, 409, 'PAYMENT_CALLBACK_STATE_CONFLICT', 'Booking no longer matches the acknowledged Payment event.');
      }
      return res.status(200).json({
        bookingId: bookingId.data,
        status: expectedStatus,
        duplicate: true,
      });
    }

    return res.status(200).json(result.result);
  } catch (error) {
    if (error instanceof InternalSecurityError) {
      const code = error.code === 'IDEMPOTENCY_CONFLICT'
        ? 'PAYMENT_CALLBACK_CONFLICT'
        : error.code;
      return sendError(res, error.status, code, 'Internal Payment event was rejected.');
    }
    if (error instanceof PaymentConfirmationError) {
      return sendError(res, error.status, error.code, error.message);
    }
    console.error('Payment result processing failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment result could not be processed.');
  }
}
