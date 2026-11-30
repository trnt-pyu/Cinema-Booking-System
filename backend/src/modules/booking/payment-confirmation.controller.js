import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { applyPaymentResult, PaymentConfirmationError } from './payment-confirmation.service.js';
import {
  consumeSignedEvent,
  InternalSecurityError,
  requireInternalApiKey as sharedRequireInternalApiKey,
  verifySignedEvent,
} from '../security/internal-security.js';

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

export function requireInternalApiKey(req, res, next) {
  const secret = req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY;
  return sharedRequireInternalApiKey(secret)(req, res, next);
}

export function requireInternalSignature(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const event = verifySignedEvent({
      secret: req.app.locals.internalHmacSecret || process.env.INTERNAL_HMAC_SECRET,
      source: req.get('X-Internal-Source'),
      eventId: req.get('X-Internal-Event-Id'),
      timestamp: req.get('X-Internal-Timestamp'),
      signature: req.get('X-Internal-Signature'),
      method: req.method,
      path: req.path,
      rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
    });
    if (event.source !== 'payment-service') {
      return sendError(res, 401, 'INVALID_INTERNAL_SOURCE', 'Internal event source is invalid.');
    }
    req.internalEvent = event;
    return next();
  } catch (error) {
    if (error instanceof InternalSecurityError) {
      return sendError(res, error.status, error.code, 'Internal request verification failed.');
    }
    return sendError(res, 503, 'INTERNAL_AUTH_UNAVAILABLE', 'Internal request verification is unavailable.');
  }
}

export async function paymentResultHandler(req, res) {
  const bookingId = z.uuid().safeParse(req.params.id);
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!bookingId.success || rawBody.length === 0) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid payment result.', [
      ...(!bookingId.success ? [{ field: 'id', message: 'Must be a UUID.' }] : []),
      ...(rawBody.length === 0 ? [{ field: 'body', message: 'A JSON request body is required.' }] : []),
    ]);
  }

  let body;
  try {
    body = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return sendError(res, 400, 'INVALID_JSON', 'Payment result body is invalid JSON.');
  }

  const parsed = paymentResultSchema.safeParse(body);
  if (!parsed.success) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid payment result.', parsed.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    })));
  }

  const pathBookingId = bookingId.data.toLowerCase();
  const payloadBookingId = parsed.data.bookingId?.toLowerCase?.();
  if (
    payloadBookingId !== undefined
    || parsed.data.paymentId.toLowerCase() !== req.internalEvent.eventId.toLowerCase()
  ) {
    // The callback schema has no caller-controlled bookingId; the signed path is authoritative.
    if (payloadBookingId !== undefined) {
      return sendError(res, 409, 'PAYMENT_CALLBACK_CONFLICT', 'Signed Booking path does not match the callback contract.');
    }
  }

  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Booking service is unavailable.');
  }

  try {
    const consumed = await consumeSignedEvent(database, req.internalEvent, (trx) =>
      applyPaymentResult(trx, {
        bookingId: pathBookingId,
        ...parsed.data,
      }));
    let acknowledgement;
    if (!consumed.duplicate) {
      const response = consumed.result;
      acknowledgement = {
        bookingId: response.bookingId,
        status: response.status,
        ticketsIssued: response.ticketsIssued,
        ...(response.confirmedBooking ? { confirmedBooking: response.confirmedBooking } : {}),
      };
    } else {
      // Duplicate delivery returns a stable acknowledgement without re-running
      // Ticket issuance; the original database effects committed with the receipt.
      const booking = await database('bookings').where({ id: pathBookingId }).first(['id', 'status']);
      if (!booking) return sendError(res, 404, 'BOOKING_NOT_FOUND', 'Booking does not exist.');
      const ticketsIssued = await database('tickets').where({ booking_id: pathBookingId }).count('* as count').first();
      acknowledgement = {
        bookingId: booking.id,
        status: booking.status,
        ticketsIssued: Number(ticketsIssued?.count || 0),
      };
    }
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(acknowledgement);
  } catch (error) {
    if (error instanceof InternalSecurityError) {
      return sendError(res, error.status, error.code, 'Internal event replay verification failed.');
    }
    if (error instanceof PaymentConfirmationError) {
      return sendError(res, error.status, error.code, error.message);
    }
    console.error('Payment result processing failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment result could not be processed.');
  }
}
