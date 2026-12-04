import { Buffer } from 'node:buffer';
import express from 'express';
import { z } from 'zod';
import {
  applyPaymentResult,
  getPaymentEligibility,
  PaymentConfirmationError,
} from './payment-confirmation.service.js';
import { confirmedBookingSchema } from '../ticket/ticket.contract.js';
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
const paymentAccessSchema = z.object({
  bookingId: z.uuid(),
  operation: z.enum(['process', 'access']),
  simulateOutcome: z.enum(['succeeded', 'failed']).nullable().optional(),
  actor: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('customer'),
      userId: z.uuid(),
      authVersion: z.number().int().nonnegative(),
    }),
    z.object({ type: z.literal('guest'), bookingId: z.uuid() }),
  ]),
});

function sendError(res, status, code, message, details = null) {
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({ error: { code, message, details } });
}

const rawPaymentResult = express.raw({
  type: 'application/json',
  limit: '100kb',
});

export function readPaymentResultBytes(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const contentType = req.get('Content-Type') || '';
  if (!/^application\/json(?:\s*;.*)?$/i.test(contentType)) {
    return sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Callback Content-Type must be application/json.');
  }
  const contentEncoding = req.get('Content-Encoding');
  if (contentEncoding && contentEncoding.toLowerCase() !== 'identity') {
    return sendError(res, 415, 'UNSUPPORTED_CONTENT_ENCODING', 'Compressed internal callback bodies are not supported.');
  }

  return rawPaymentResult(req, res, (error) => {
    if (error?.type === 'entity.too.large') {
      return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Internal callback body is too large.');
    }
    if (error) {
      return sendError(res, 400, 'INVALID_REQUEST_BODY', 'Internal callback body could not be read.');
    }
    req.rawBody = Buffer.isBuffer(req.body) ? Buffer.from(req.body) : Buffer.alloc(0);
    return next();
  });
}

export function parsePaymentResultJson(req, res, next) {
  try {
    req.body = JSON.parse(req.rawBody.toString('utf8'));
    return next();
  } catch {
    return sendError(res, 400, 'INVALID_JSON', 'Invalid JSON body.');
  }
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
      rawBody: req.rawBody,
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
        .first(['id', 'status', 'showtime_id', 'reference_code']);
      const expectedBookingStates = parsed.data.status === 'succeeded'
        ? ['confirmed']
        : ['cancelled', 'expired'];
      const expectedStatus = parsed.data.status === 'succeeded' ? 'confirmed' : 'cancelled';
      if (!booking || !expectedBookingStates.includes(booking.status)) {
        return sendError(res, 409, 'PAYMENT_CALLBACK_STATE_CONFLICT', 'Booking no longer matches the acknowledged Payment event.');
      }
      if (expectedStatus === 'cancelled') {
        return res.status(200).json({
          bookingId: bookingId.data,
          status: expectedStatus,
          ticketsIssued: 0,
          duplicate: true,
        });
      }
      const tickets = await database('tickets')
        .where({ booking_id: bookingId.data })
        .orderBy('booking_seat_id', 'asc')
        .select(['booking_seat_id']);
      if (tickets.length === 0) {
        return sendError(
          res,
          409,
          'PAYMENT_CALLBACK_STATE_CONFLICT',
          'Confirmed Booking is missing its acknowledged Tickets.',
        );
      }
      const confirmedBooking = confirmedBookingSchema.parse({
        bookingId: booking.id,
        referenceCode: booking.reference_code,
        status: 'confirmed',
        showtimeId: booking.showtime_id,
        bookingSeatIds: tickets.map((ticket) => ticket.booking_seat_id),
      });
      return res.status(200).json({
        bookingId: bookingId.data,
        status: expectedStatus,
        ticketsIssued: tickets.length,
        confirmedBooking,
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

export async function paymentAccessHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const bookingId = z.uuid().safeParse(req.params.id);
  const parsed = paymentAccessSchema.safeParse(req.body);
  if (!bookingId.success || !parsed.success || bookingId.data !== parsed.data.bookingId) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid payment access request.');
  }
  const database = req.app.locals.db;
  if (!database) {
    return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Booking service is unavailable.');
  }
  try {
    const result = await database.transaction((trx) => getPaymentEligibility(trx, parsed.data));
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof PaymentConfirmationError) {
      return sendError(res, error.status, error.code, error.message);
    }
    console.error('Payment access validation failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment access could not be validated.');
  }
}
