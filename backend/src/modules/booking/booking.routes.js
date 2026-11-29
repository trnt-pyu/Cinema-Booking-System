import { Router } from 'express';
import {
  createBookingHandler,
  listProductsHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', releaseBookingHoldHandler);
bookingRouter.get('/products', listProductsHandler);
