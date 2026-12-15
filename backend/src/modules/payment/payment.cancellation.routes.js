import { Router, raw } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { setVerifiedParentRequestId, logModuleError } from '../../config/security-logger.js';
import { requireInternalApiKey, verifySignedEvent, InternalSecurityError } from '../../security/internal-security.js';
import { verifyRequestCorrelation } from '../../security/request-correlation.js';
import { SERVICE_SCOPES } from '../../security/service-token.js';
import { requireServiceToken } from '../../security/service-token.middleware.js';
import { PaymentServiceError, reserveCancellationPayment, refundCancellationPayment } from './payment.service.js';

const uuid = z.uuid();
export const reservationSchema = z.object({ bookingId: uuid, intentId: uuid }).strict();
export const refundSchema = reservationSchema.extend({
  paymentId: uuid,
  amountVnd: z.number().int().nonnegative().safe(),
  reservationVersion: uuid,
});
const rawJson = raw({ type: 'application/json', limit: '100kb', inflate: false });

function sendError(res, status, code) {
  return res.status(status).json({ error: { code, message: 'Internal cancellation request failed.', details: null } });
}

export function createPaymentCancellationRouter(options = {}) {
  const router = Router();
  // The app-level limiter bounds keys; this also protects independently mounted routers.
  const limiter = rateLimit({
    windowMs: options.windowMs ?? 60000,
    limit: options.limit ?? 600,
    standardHeaders: 'draft-6',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED'),
  });
  for (const [kind, path, scope, schema] of [
    ['reserve', '/payments/cancellation-reservations', SERVICE_SCOPES.cancellationReserve, reservationSchema],
    ['refund', '/payments/cancellation-refunds', SERVICE_SCOPES.refund, refundSchema],
  ]) {
    router.post(
      path,
      (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
      limiter,
      (req, res, next) => requireInternalApiKey(req.app.locals.internalApiKey || process.env.INTERNAL_API_KEY)(req, res, next),
      requireServiceToken(scope),
      (req, res, next) => (req.app.locals.c10PaymentOwnershipEnabled
        ? next() : sendError(res, 503, 'CANCELLATION_PROTOCOL_UNAVAILABLE')),
      (req, res, next) => {
        if (!/^application\/json(?:\s*;.*)?$/i.test(req.get('Content-Type') || '')
          || (req.get('Content-Encoding') || 'identity').toLowerCase() !== 'identity') {
          return sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
        }
        return rawJson(req, res, (error) => {
          if (error) return sendError(res, error.type === 'entity.too.large' ? 413 : 400, 'INVALID_REQUEST_BODY');
          return next();
        });
      },
      async (req, res) => {
        const fullPath = `/internal/v1${path}`;
        const secret = req.app.locals.internalHmacSecret || process.env.INTERNAL_HMAC_SECRET;
        let event;
        try {
          if (!Buffer.isBuffer(req.body) || req.originalUrl !== fullPath) return sendError(res, 400, 'INVALID_REQUEST_BODY');
          event = verifySignedEvent({
            secret,
            source: req.get('X-Internal-Source'),
            eventId: req.get('X-Internal-Event-Id'),
            timestamp: req.get('X-Internal-Timestamp'),
            signature: req.get('X-Internal-Signature'),
            method: 'POST',
            path: fullPath,
            rawBody: req.body,
          });
          if (event.source !== 'core-service') return sendError(res, 401, 'INVALID_INTERNAL_SOURCE');
          const parent = verifyRequestCorrelation(secret, req.get('X-Internal-Signature'),
            req.get('X-Request-Id'), req.get('X-Internal-Request-Id-Proof'));
          if (!parent) return sendError(res, 401, 'INVALID_SIGNATURE');
          setVerifiedParentRequestId(req, parent);
        } catch (error) {
          return sendError(res, error instanceof InternalSecurityError ? error.status : 503,
            error instanceof InternalSecurityError ? error.code : 'INTERNAL_AUTH_UNAVAILABLE');
        }
        let parsed;
        try {
          parsed = schema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(req.body)));
        } catch {
          return sendError(res, 400, 'INVALID_JSON');
        }
        if (!parsed.success || event.eventId !== parsed.data.intentId.toLowerCase()) {
          return sendError(res, 400, 'VALIDATION_ERROR');
        }
        if (kind === 'refund' && req.get('Idempotency-Key') !== `refund:${parsed.data.paymentId.toLowerCase()}`) {
          return sendError(res, 400, 'VALIDATION_ERROR');
        }
        const database = req.app.locals.db;
        if (!database) return sendError(res, 503, 'PAYMENT_UNAVAILABLE');
        try {
          const source = `${event.source}:${kind}`;
          await database.transaction(async (trx) => {
            const [inserted] = await trx('payment_internal_event_receipts')
              .insert({ source, event_id: event.eventId, fingerprint: event.fingerprint })
              .onConflict(['source', 'event_id']).ignore().returning('event_id');
            if (!inserted) {
              const prior = await trx('payment_internal_event_receipts')
                .where({ source, event_id: event.eventId }).first('fingerprint');
              if (!prior || prior.fingerprint !== event.fingerprint) throw new InternalSecurityError('IDEMPOTENCY_CONFLICT', 409);
            }
          });
          const result = kind === 'reserve'
            ? await reserveCancellationPayment(database, parsed.data)
            : await refundCancellationPayment(database, { ...parsed.data, idempotencyKey: req.get('Idempotency-Key') });
          return res.status(result.status === 'pending' ? 202 : 200).json(result);
        } catch (error) {
          if (error instanceof PaymentServiceError || error instanceof InternalSecurityError) {
            return sendError(res, error.status, error.code);
          }
          logModuleError(req, 'payment_cancellation_request_failure');
          return sendError(res, 500, 'INTERNAL_SERVER_ERROR');
        }
      },
    );
  }
  return router;
}
