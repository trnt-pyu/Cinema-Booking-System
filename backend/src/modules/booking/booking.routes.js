import { Router } from 'express';
import {
  createBookingHandler,
  listProductsHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { optionalAuthenticate } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  return next();
}

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', noStore, optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', noStore, optionalAuthenticate, releaseBookingHoldHandler);
bookingRouter.get('/products', listProductsHandler);
