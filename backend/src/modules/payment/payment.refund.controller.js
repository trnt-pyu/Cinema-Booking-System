import { z } from 'zod';
import {
  processInternalRefund,
  PaymentServiceError,
} from './payment.service.js';
import { logModuleError } from '../../config/security-logger.js';

export const refundSchema = z.object({
  paymentId: z.uuid(),
  bookingId: z.uuid(),
  amountVnd: z.number().int().nonnegative(),
  reason: z.string().trim().min(1).max(255).optional(),
}).strict();

export async function internalRefundHandler(req, res) {
  const parsed = refundSchema.safeParse(req.body);
  const idempotencyKey = req.get('Idempotency-Key');
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Yêu cầu hoàn tiền không hợp lệ.',
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }
  if (!req.app.locals.db) {
    return res.status(503).json({
      error: { code: 'PAYMENT_UNAVAILABLE', message: 'Dịch vụ thanh toán tạm không khả dụng.', details: null },
    });
  }
  try {
    const result = await processInternalRefund(req.app.locals.db, {
      ...parsed.data,
      idempotencyKey,
    });
    return res.status(result.status === 'refunded' ? 200 : 202).json(result);
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return res.status(error.status).json({
        error: {
          code: error.code,
          message: error.code === 'PAYMENT_NOT_FOUND'
            ? 'Không tìm thấy giao dịch thanh toán.'
            : error.code === 'PAYMENT_BOOKING_MISMATCH'
              ? 'Giao dịch thanh toán không thuộc booking hoặc số tiền này.'
              : error.message,
          details: null,
        },
      });
    }
    logModuleError(req, 'payment_refund_request_failure');
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể xử lý yêu cầu hoàn tiền.', details: null },
    });
  }
}
