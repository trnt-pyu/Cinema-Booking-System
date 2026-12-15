import { Buffer } from 'node:buffer';
import express from 'express';
import { z } from 'zod';
import {
  applyPaymentResult,
  getPaymentEligibility,
  getDuplicatePaymentResult,
  PaymentConfirmationError,
} from './payment-confirmation.service.js';
import {
  consumeSignedEvent,
  InternalSecurityError,
  requireInternalApiKey,
  verifySignedEvent,
} from '../../security/internal-security.js';
import { logModuleError, setVerifiedParentRequestId, outboundRequestIdHeaders } from '../../config/security-logger.js';
import { verifyRequestCorrelation } from '../../security/request-correlation.js';

export const paymentResultSchema = z.object({
  paymentId: z.uuid(),
  providerReference: z.string().min(1).max(255),
  status: z.enum(['succeeded', 'failed']),
  amountVnd: z.number().int().nonnegative(),
  paidAt: z.iso.datetime({ offset: true }).nullable(),
});
export const paymentAccessSchema = z.object({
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
      path: `${req.baseUrl}${req.path}`,
      rawBody: req.rawBody,
    });
    if (event.source !== 'payment-service') {
      return sendError(res, 401, 'INVALID_INTERNAL_SOURCE', 'Internal event source is invalid.');
    }
    const parentId = verifyRequestCorrelation(secret, req.get('X-Internal-Signature'),
      req.get('X-Request-Id'), req.get('X-Internal-Request-Id-Proof'));
    if (parentId) setVerifiedParentRequestId(req, parentId);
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
        // Plaintext exists only for the original committed issuance, never a public response.
        deliveryTickets: response.tickets,
        bookingId: response.bookingId,
        status: response.status,
        ticketsIssued: response.ticketsIssued,
        ...(response.confirmedBooking ? { confirmedBooking: response.confirmedBooking } : {}),
      };
    });

    if (result.duplicate) {
      const duplicateResult = await getDuplicatePaymentResult(database, {
        bookingId: bookingId.data,
        paymentStatus: parsed.data.status,
      });
      return res.status(200).json(duplicateResult);
    }

    const { deliveryTickets, ...publicResult } = result.result;
    // consumeSignedEvent has committed. Acknowledge Payment before best-effort email.
    res.status(200).json(publicResult);
    if (publicResult.status === 'confirmed' && deliveryTickets?.length) {
      try {
        req.app.locals.issuedTicketDelivery?.submit({ database, bookingId: bookingId.data,
          tickets: deliveryTickets, eventId: parsed.data.paymentId.toLowerCase(),
          requestId: outboundRequestIdHeaders(req)['X-Request-Id'] });
      } catch { logModuleError(req, 'ticket_email_dispatch_failure'); }
    }
    return;
  } catch (error) {
    if (error instanceof InternalSecurityError) {
      const code = error.code === 'IDEMPOTENCY_CONFLICT'
        ? 'PAYMENT_CALLBACK_CONFLICT'
        : error.code;
      return sendError(res, error.status, code, 'Internal Payment event was rejected.');
    }
    if (error instanceof PaymentConfirmationError) {
      return sendError(
        res,
        error.status,
        error.code,
        error.message,
        error.details,
      );
    }
    logModuleError(req, 'payment_result_processing_failure');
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
    logModuleError(req, 'payment_access_validation_failure');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Payment access could not be validated.');
  }
}
