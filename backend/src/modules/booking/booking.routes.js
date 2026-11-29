import { Router } from 'express';
import {
  createBookingHandler,
  listProductsHandler,
  listShowtimeSeatsHandler,
  releaseBookingHoldHandler,
} from './booking.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', listShowtimeSeatsHandler);
bookingRouter.post('/bookings', createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', releaseBookingHoldHandler);
bookingRouter.get('/products', listProductsHandler);
