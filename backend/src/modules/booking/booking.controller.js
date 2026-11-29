import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import {
  bookingIdParamSchema,
  createBookingSchema,
  idempotencyKeySchema,
  showtimeSeatParamSchema,
} from './booking.schema.js';
import { verifyAccessToken } from '../../middleware/auth.middleware.js';

function getSecret(req) {
  return req.app?.locals?.jwtSecret || process.env.AUTH_JWT_SECRET || null;
}

async function optionalCustomer(req) {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  const secret = getSecret(req);
  if (!secret) return null;
  const user = await verifyAccessToken(token, secret);
  return user?.role === 'customer' ? user : null;
}

export function listShowtimeSeatsHandler(req, res) {
  const result = showtimeSeatParamSchema.safeParse(req.params);
  if (!result.success) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Mã suất chiếu không hợp lệ.',
        details: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Dịch vụ đặt vé tạm không khả dụng.',
        details: null,
      },
    });
  }

  const service = new BookingService(new BookingRepository(db));
  return service.listShowtimeSeats(result.data.id)
    .then((body) => res.json(body))
    .catch((error) => {
      if (error instanceof BookingError) {
        return res.status(error.status).json({
          error: { code: error.code, message: error.message, details: null },
        });
      }
      console.error('BOOKING_SEAT_AVAILABILITY_ERROR');
      return res.status(500).json({
        error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
      });
    });
}

export async function createBookingHandler(req, res) {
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
    const customer = await optionalCustomer(req);
    if (req.headers.authorization && !customer) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Access token không hợp lệ.', details: null },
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
    const service = new BookingService(new BookingRepository(db));
    const body = await service.createBooking(parsed.data, customer, idempotency.data);
    return res.status(201).json(body);
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({
        error: { code: error.code, message: error.message, details: null },
      });
    }
    console.error('BOOKING_CREATE_ERROR');
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function releaseBookingHoldHandler(req, res) {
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
    const customer = await optionalCustomer(req);
    if (req.headers.authorization && !customer) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Access token không hợp lệ.', details: null },
      });
    }
    const service = new BookingService(new BookingRepository(db));
    const body = await service.releaseBookingHold(parsed.data.id, {
      customer,
      guestCheckoutToken: req.get('X-Guest-Checkout-Token'),
    });
    return res.json(body);
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({
        error: { code: error.code, message: error.message, details: null },
      });
    }
    console.error('BOOKING_HOLD_RELEASE_ERROR');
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
    const service = new BookingService(new BookingRepository(db));
    return res.json(await service.listProducts());
  } catch (error) {
    console.error('PRODUCT_LIST_ERROR', error);
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể tải danh mục sản phẩm.', details: null },
    });
  }
}
