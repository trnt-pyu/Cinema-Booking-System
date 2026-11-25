import { Router } from 'express';
import {
  createBookingHandler,
  listProductsHandler,
  listShowtimeSeatsHandler,
} from './booking.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', listShowtimeSeatsHandler);
bookingRouter.get('/products', listProductsHandler);
bookingRouter.post('/bookings', createBookingHandler);
