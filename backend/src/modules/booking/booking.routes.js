import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  createBookingHandler,
  getAdminBookingsHandler,
  getCustomerBookingDetailHandler,
  getCustomerBookingHistoryHandler,
  listProductsHandler,
  releaseBookingHoldHandler,
  cancelBookingHandler,
} from './booking.controller.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { authenticate, optionalAuthenticate, requireRole } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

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

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', noStore, strictAuthorization, optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', noStore, strictAuthorization, optionalAuthenticate, releaseBookingHoldHandler);
bookingRouter.get('/products', listProductsHandler);
bookingRouter.get(
  '/bookings/me',
  noStore,
  authenticate,
  requireRole('customer'),
  getCustomerBookingHistoryHandler,
);
bookingRouter.get(
  '/bookings/:referenceCode',
  noStore,
  authenticate,
  requireRole('customer'),
  getCustomerBookingDetailHandler,
);
bookingRouter.get(
  '/admin/bookings',
  noStore,
  authenticate,
  requireRole('admin', 'manager'),
  getAdminBookingsHandler,
);

export function createBookingRouter() {
  return bookingRouter;
}

export function createCancellationRouter(options = {}) {
  const router = Router();
  // The app-level limiter also protects requests before JSON parsing.
  const limiter = rateLimit({
    windowMs: options.windowMs ?? 60000,
    limit: options.limit ?? 20,
    standardHeaders: 'draft-6',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.set('Cache-Control', 'no-store');
      return res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null },
      });
    },
  });
  router.post('/bookings/:id/cancel', noStore, limiter, strictAuthorization, optionalAuthenticate, cancelBookingHandler);
  return router;
}
