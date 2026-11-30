import { Router } from 'express';
import {
  createBookingHandler,
  getCustomerBookingsHandler,
  listProductsHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { authenticate, optionalAuthenticate, requireRole } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  return next();
}

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.get('/bookings/me', noStore, authenticate, requireRole('customer'), getCustomerBookingsHandler);
bookingRouter.post('/bookings', noStore, optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', noStore, optionalAuthenticate, releaseBookingHoldHandler);
bookingRouter.get('/products', listProductsHandler);
