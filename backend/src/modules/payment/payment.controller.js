import { z } from 'zod';
import {
  getPaymentResult,
  PaymentServiceError,
  processSimulatedPayment,
} from './payment.service.js';
import { logModuleError, outboundRequestIdHeaders } from '../../config/security-logger.js';

export const processPaymentSchema = z.object({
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
  return process.env.NODE_ENV === 'test';
}

function sendError(res, status, code, message, details = null) {
  return res.status(status).json({ error: { code, message, details } });
}

function handleError(req, res, error) {
  if (error instanceof PaymentServiceError) {
    const messages = {
      CORE_CONFIRMATION_UNAVAILABLE: 'Dịch vụ xác nhận thanh toán tạm không khả dụng.',
      IDEMPOTENCY_CONFLICT: 'Idempotency-Key đã được dùng cho yêu cầu khác.',
      PAYMENT_IN_PROGRESS: 'Giao dịch thanh toán đang được xử lý.',
      PAYMENT_ALREADY_PROCESSED: 'Booking đã có giao dịch thanh toán.',
      PAYMENT_METHOD_UNSUPPORTED: 'Phương thức thanh toán không được hỗ trợ.',
      BOOKING_NOT_FOUND: 'Không tìm thấy booking.',
    };
    return sendError(
      res,
      error.status,
      error.code,
      messages[error.code] || error.message,
    );
  }
  logModuleError(req, 'payment_request_failure');
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Không thể xử lý yêu cầu thanh toán.');
}

export async function processPaymentHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!simulatorEnabled(req)) {
    return sendError(res, 404, 'SIMULATOR_DISABLED', 'Payment simulator đã bị tắt.');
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
    return sendError(res, 503, 'PAYMENT_UNAVAILABLE', 'Dịch vụ thanh toán tạm không khả dụng.');
  }
  try {
    const result = await processSimulatedPayment(database, {
      ...parsed.data,
      idempotencyKey: idempotencyKey.data,
      actor: req.paymentActor,
      coreClient: req.app.locals.coreClient,
      outboundHeaders: outboundRequestIdHeaders(req),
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
    return sendError(res, 503, 'PAYMENT_UNAVAILABLE', 'Dịch vụ thanh toán tạm không khả dụng.');
  }
  try {
    const result = await getPaymentResult(database, req.app.locals.coreClient, {
      bookingId: bookingId.data,
      userId: req.paymentActor.userId,
      authVersion: req.paymentActor.authVersion,
      outboundHeaders: outboundRequestIdHeaders(req),
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(req, res, error);
  }
}
