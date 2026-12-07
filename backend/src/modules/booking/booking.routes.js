import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  cancelBookingHandler,
  createBookingHandler,
  getAdminBookingsHandler,
  getCustomerBookingDetailHandler,
  getCustomerBookingHistoryHandler,
  listProductsHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { authenticate, optionalAuthenticate, requireRole } from '../../middleware/auth.middleware.js';

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  return next();
}

function strictAuthorization(req, res, next) {
  const header = req.headers.authorization;
  if (header === undefined || /^Bearer \S+$/.test(header)) return next();
  return res.status(401).json({
    error: { code: 'UNAUTHORIZED', message: 'Thiếu access token hoặc token không hợp lệ.', details: null },
  });
}

export function createBookingRouter() {
  const bookingRouter = Router();
  const bookingWriteLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    legacyHeaders: false,
    standardHeaders: 'draft-6',
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
    }),
  });
  const cancellationLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    legacyHeaders: false,
    standardHeaders: 'draft-6',
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
    }),
  });
  const customerBookingDetailLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    legacyHeaders: false,
    standardHeaders: 'draft-6',
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
    }),
  });
  const customerBookingHistoryLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    legacyHeaders: false,
    standardHeaders: 'draft-6',
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
    }),
  });
  const adminBookingsLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    legacyHeaders: false,
    standardHeaders: 'draft-6',
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
    }),
  });

  bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
  bookingRouter.post('/bookings', noStore, bookingWriteLimiter, strictAuthorization, optionalAuthenticate, createBookingHandler);
  bookingRouter.delete('/bookings/:id/hold', noStore, bookingWriteLimiter, strictAuthorization, optionalAuthenticate, releaseBookingHoldHandler);
  bookingRouter.post('/bookings/:id/cancel', noStore, cancellationLimiter, strictAuthorization, optionalAuthenticate, cancelBookingHandler);
  bookingRouter.get('/products', listProductsHandler);
  bookingRouter.get(
    '/bookings/me',
    noStore,
    customerBookingHistoryLimiter,
    authenticate,
    requireRole('customer'),
    getCustomerBookingHistoryHandler,
  );
  bookingRouter.get(
    '/bookings/:referenceCode',
    noStore,
    customerBookingDetailLimiter,
    authenticate,
    requireRole('customer'),
    getCustomerBookingDetailHandler,
  );
  bookingRouter.get(
    '/admin/bookings',
    noStore,
    adminBookingsLimiter,
    authenticate,
    requireRole('admin', 'manager'),
    getAdminBookingsHandler,
  );
  return bookingRouter;
}
