import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import {
  bookingIdParamSchema,
  customerBookingsQuerySchema,
  createBookingSchema,
  idempotencyKeySchema,
} from './booking.schema.js';
import { validationDetails } from '../../utils/validation.js';
import { logModuleError } from '../../config/security-logger.js';

function getCustomer(req) {
  if (!req.user) return null;
  if (req.user.role !== 'customer') {
    throw new BookingError(
      403,
      'FORBIDDEN_ROLE',
      'Chỉ Customer mới được phép thực hiện thao tác đặt chỗ.',
    );
  }
  return { userId: req.user.userId, role: req.user.role };
}

function sendBookingError(res, error) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, details: null },
    });
  }
  return null;
}

function logUnexpectedBookingError(event, error, req) {
  logModuleError(req, event, error);
}

function createBookingRepository(req) {
  return new BookingRepository(req.app.locals.db, {
    bookingAccessTokenSecret: req.app.locals.bookingAccessTokenSecret
      || process.env.BOOKING_ACCESS_TOKEN_SECRET,
  });
}

export async function createBookingHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }

  try {
    const customer = getCustomer(req);
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu đặt vé không hợp lệ.',
          details: validationDetails(parsed.error),
        },
      });
    }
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
    const service = new BookingService(createBookingRepository(req));
    const body = await service.createBooking(parsed.data, customer, idempotency.data);
    return res.status(201).json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_CREATE_ERROR', error, req);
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
    const customer = getCustomer(req);
    const service = new BookingService(createBookingRepository(req));
    const body = await service.releaseBookingHold(parsed.data.id, {
      customer,
      guestCheckoutToken: req.get('X-Guest-Checkout-Token'),
    });
    return res.json(body);
  } catch (error) {
    const handled = sendBookingError(res, error);
    if (handled) return handled;
    logUnexpectedBookingError('BOOKING_HOLD_RELEASE_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function listProductsHandler(req, res) {
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }
  try {
    const service = new BookingService(createBookingRepository(req));
    return res.json(await service.listProducts());
  } catch (error) {
    logUnexpectedBookingError('PRODUCT_LIST_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể tải danh mục sản phẩm.', details: null },
    });
  }
}


export async function getCustomerBookingsHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = customerBookingsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Tham số phân trang không hợp lệ.',
        details: validationDetails(parsed.error),
      },
    });
  }

  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Booking service is unavailable.', details: null },
    });
  }

  try {
    const service = new BookingService(new BookingRepository(db));
    return res.status(200).json(await service.listCustomerBookings(req.user.userId, parsed.data));
  } catch (error) {
    logUnexpectedBookingError('CUSTOMER_BOOKING_HISTORY_ERROR', error, req);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Booking history could not be loaded.', details: null },
    });
  }
}
