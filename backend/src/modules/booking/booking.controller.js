import { BookingRepository } from './booking.repository.js';
import { BookingService, BookingError } from './booking.service.js';
import { createBookingSchema, processPaymentSchema, showtimeSeatParamSchema } from './booking.schema.js';
import { verifyAccessToken } from '../../middleware/auth.middleware.js';
import { issueTicketsForConfirmedBooking } from '../ticket/ticket.service.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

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
    const service = new BookingService(new BookingRepository(db));
    const body = await service.createBooking(parsed.data, customer);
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

function validateGuestCheckoutToken(token, bookingId) {
  if (!token || !process.env.BOOKING_ACCESS_TOKEN_SECRET) return false;
  const parts = String(token).split('.');
  if (parts.length !== 4) return false;
  const [bookingIdPart, expiresAtPart, signature, nonce] = parts;
  if (!nonce || bookingIdPart !== bookingId) return false;
  if (Number(expiresAtPart) * 1000 <= Date.now()) return false;
  const expected = createHmac('sha256', process.env.BOOKING_ACCESS_TOKEN_SECRET)
    .update(`${bookingIdPart}.${expiresAtPart}`)
    .digest('base64url');
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

export async function listProductsHandler(req, res) {
  const db = req.app.locals.db;
  if (!db) return res.status(503).json({
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
  });
  try {
    const products = await db('products').orderBy('name', 'asc');
    return res.json({
      data: products.map((product) => ({
        id: product.id,
        name: product.name,
        priceVnd: Number(product.price_vnd),
        imageUrl: product.image_url ?? null,
      })),
    });
  } catch {
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}

export async function listCustomerBookingsHandler(req, res) {
  const db = req.app.locals.db;
  if (!db) {
    return res.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.', details: null },
    });
  }
  try {
    const service = new BookingService(new BookingRepository(db));
    return res.json(await service.listCustomerBookings(req.user.userId));
  } catch {
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Không thể tải lịch sử đặt vé.', details: null },
    });
  }
}

export async function processPaymentHandler(req, res) {
  const parsed = processPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu thanh toán không hợp lệ.', details: parsed.error.issues },
    });
  }
  const idempotencyKey = req.headers['idempotency-key'];
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Thiếu Idempotency-Key.', details: null },
    });
  }

  const db = req.app.locals.db;
  if (!db) return res.status(503).json({
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ thanh toán tạm không khả dụng.', details: null },
  });

  try {
    const customer = await optionalCustomer(req);
    const result = await db.transaction(async (trx) => {
      const booking = await trx('bookings').where({ id: parsed.data.bookingId }).forUpdate().first();
      if (!booking) throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy đơn đặt vé.');

      if (customer) {
        if (!booking.user_id || booking.user_id !== customer.userId) {
          throw new BookingError(403, 'INVALID_BOOKING_ACCESS', 'Không có quyền truy cập đơn này.');
        }
      } else {
        const guestToken = req.headers['x-guest-checkout-token'];
        if (!validateGuestCheckoutToken(guestToken, booking.id)) {
          throw new BookingError(403, 'INVALID_BOOKING_ACCESS', 'Guest checkout token không hợp lệ.');
        }
      }

      const existingPayment = await trx('payments')
        .where({ booking_id: booking.id })
        .forUpdate()
        .first();
      if (existingPayment?.idempotency_key && existingPayment.idempotency_key !== idempotencyKey) {
        throw new BookingError(409, 'PAYMENT_IDEMPOTENCY_CONFLICT', 'Idempotency-Key không khớp.');
      }

      if (existingPayment?.status === 'succeeded') {
        const issued = await issueTicketsForConfirmedBooking(trx, booking.id);
        return { status: 'confirmed', paymentStatus: 'succeeded', ticketsIssued: issued.tickets.length };
      }

      if (parsed.data.result === 'failed') {
        if (!existingPayment) {
          await trx('payments').insert({
            booking_id: booking.id,
            amount_vnd: booking.total_amount_vnd,
            status: 'failed',
            idempotency_key: idempotencyKey,
          });
        } else {
          await trx('payments').where({ id: existingPayment.id }).update({ status: 'failed', idempotency_key: idempotencyKey });
        }
        await trx('showtime_seats')
          .where({ held_by_booking_id: booking.id })
          .update({ status: 'available', held_by_booking_id: null, hold_expires_at: null });
        await trx('bookings').where({ id: booking.id }).update({ status: 'cancelled' });
        return { status: 'cancelled', paymentStatus: 'failed', ticketsIssued: 0 };
      }

      const heldSeats = await trx('showtime_seats')
        .where({ held_by_booking_id: booking.id })
        .forUpdate()
        .select('id', 'status', 'hold_expires_at');
      if (booking.status !== 'pending' || heldSeats.length === 0
        || heldSeats.some((seat) => seat.status !== 'held'
          || new Date(seat.hold_expires_at).getTime() <= Date.now())) {
        throw new BookingError(409, 'BOOKING_HOLD_EXPIRED', 'Lượt giữ ghế đã hết hạn.');
      }

      const paidAt = new Date();
      if (!existingPayment) {
        await trx('payments').insert({
          booking_id: booking.id,
          amount_vnd: booking.total_amount_vnd,
          status: 'succeeded',
          idempotency_key: idempotencyKey,
          paid_at: paidAt,
        });
      } else {
        await trx('payments').where({ id: existingPayment.id }).update({
          status: 'succeeded',
          idempotency_key: idempotencyKey,
          paid_at: paidAt,
        });
      }
      await trx('showtime_seats')
        .where({ held_by_booking_id: booking.id })
        .update({ status: 'sold', held_by_booking_id: null, hold_expires_at: null });
      await trx('bookings').where({ id: booking.id }).update({ status: 'confirmed' });

      const issued = await issueTicketsForConfirmedBooking(trx, booking.id);
      return { status: 'confirmed', paymentStatus: 'succeeded', ticketsIssued: issued.tickets.length };
    });

    return res.status(200).json({ data: { bookingId: parsed.data.bookingId, ...result } });
  } catch (error) {
    if (error instanceof BookingError) {
      return res.status(error.status).json({
        error: { code: error.code, message: error.message, details: null },
      });
    }
    console.error('PAYMENT_PROCESS_ERROR');
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  }
}
