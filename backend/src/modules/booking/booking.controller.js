import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import {
  bookingIdParamSchema,
  createBookingSchema,
  idempotencyKeySchema,
} from './booking.schema.js';
import { optionalAuthenticate } from '../../middleware/auth.middleware.js';

async function optionalCustomer(req, res) {
  const outcome = await new Promise((resolve, reject) => {
    optionalAuthenticate(req, res, (error) => {
      if (error) reject(error);
      else resolve('next');
    });
    if (res.headersSent) resolve('responded');
  });
  if (outcome !== 'next') return { responded: true };
  if (!req.user) return { customer: null };
  if (req.user.role !== 'customer') {
    return { error: new BookingError(401, 'UNAUTHORIZED', 'Tài khoản không có quyền đặt vé với vai trò Customer.') };
  }
  return { customer: { userId: req.user.userId, role: req.user.role } };
}

function sendBookingError(res, error) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, details: null },
    });
  }
  return null;
}

export async function createBookingHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu đặt vé không hợp lệ.',
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  try {
    const auth = await optionalCustomer(req, res);
    if (auth.responded) return undefined;
    if (auth.error) return sendBookingError(res, auth.error);
    const idempotency = idempotencyKeySchema.safeParse(req.get('Idempotency-Key'));
    if (!idempotency.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Idempotency-Key bắt buộc và phải là UUID hợp lệ.',
          details: [{ field: 'Idempotency-Key', message: idempotency.error.issues[0].message }],
        },
      });
    }
    const service = new BookingService(new BookingRepository(db));
    const body = await service.createBooking(parsed.data, auth.customer, idempotency.data);
    return res.status(201).json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    console.error('BOOKING_CREATE_ERROR');
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function releaseBookingHoldHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = bookingIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Mã booking không hợp lệ.', details: null },
    });
  }
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  try {
    const auth = await optionalCustomer(req, res);
    if (auth.responded) return undefined;
    if (auth.error) return sendBookingError(res, auth.error);
    const service = new BookingService(new BookingRepository(db));
    const body = await service.releaseBookingHold(parsed.data.id, {
      customer: auth.customer,
      guestCheckoutToken: req.get('X-Guest-Checkout-Token'),
    });
    return res.json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    console.error('BOOKING_HOLD_RELEASE_ERROR');
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}
