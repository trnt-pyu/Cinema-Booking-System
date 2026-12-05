import { Router } from 'express';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import {
  createBookingHandler,
  getAdminBookingsHandler,
  getCustomerBookingDetailHandler,
  getCustomerBookingHistoryHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';
import { authenticate, optionalAuthenticate, requireRole } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  return next();
}

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', noStore, optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', noStore, optionalAuthenticate, releaseBookingHoldHandler);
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
