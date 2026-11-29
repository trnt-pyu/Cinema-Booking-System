import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { applyPaymentResult, PaymentConfirmationError } from './payment-confirmation.service.js';
import {
  hashInternalPayload,
  isInternalSigningSecretConfigured,
  verifyInternalRequest,
} from '../payment/internal-signing.js';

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

export function requireInternalSignature(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const secret = req.app.locals.internalHmacSecret || process.env.INTERNAL_HMAC_SECRET;
  if (!isInternalSigningSecretConfigured(secret)) {
    return sendError(res, 503, 'INTERNAL_AUTH_NOT_CONFIGURED', 'Internal signing is not configured.');
  }
  const valid = verifyInternalRequest({
    body: req.rawBody || Buffer.alloc(0),
    eventId: req.get('X-Internal-Event-Id'),
    timestamp: req.get('X-Internal-Timestamp'),
    signature: req.get('X-Internal-Signature'),
  }, { secret });
  if (!valid) {
    return sendError(res, 401, 'INVALID_INTERNAL_SIGNATURE', 'Internal request signature is invalid.');
  }
  req.internalEventId = req.get('X-Internal-Event-Id').toLowerCase();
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
    const payloadHash = hashInternalPayload(req.rawBody || Buffer.from(JSON.stringify(req.body)));
    const data = await database.transaction(async (trx) => {
      await trx.raw(
        'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
        [req.internalEventId],
      );
      const existing = await trx('payment_callback_receipts')
        .where({ event_id: req.internalEventId, source: 'payment-service' })
        .forUpdate()
        .first(['payment_id', 'payload_hash', 'response']);
      if (existing) {
        if (
          existing.payment_id !== parsed.data.paymentId
          || existing.payload_hash !== payloadHash
        ) {
          throw new PaymentConfirmationError(
            'PAYMENT_CALLBACK_CONFLICT',
            'Event ID was already used for a different payload',
            409,
          );
        }
        return existing.response;
      }

      const response = await applyPaymentResult(trx, {
        bookingId: bookingId.data,
        ...parsed.data,
      });
      const publicResponse = {
        bookingId: response.bookingId,
        status: response.status,
        ticketsIssued: response.ticketsIssued,
        ...(response.confirmedBooking ? { confirmedBooking: response.confirmedBooking } : {}),
      };
      await trx('payment_callback_receipts').insert({
        event_id: req.internalEventId,
        payment_id: parsed.data.paymentId,
        source: 'payment-service',
        payload_hash: payloadHash,
        response: publicResponse,
      });
      return publicResponse;
    });
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof PaymentConfirmationError) {
      return sendError(res, error.status, error.code, error.message);
    }
    console.error('Payment result processing failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment result could not be processed.');
  }
}
