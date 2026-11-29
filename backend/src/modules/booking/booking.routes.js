import { Router } from 'express';
import {
  createBookingHandler,
  listCustomerBookingsHandler,
  listProductsHandler,
  listShowtimeSeatsHandler,
  processPaymentHandler,
} from './booking.controller.js';
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', listShowtimeSeatsHandler);
bookingRouter.get('/products', listProductsHandler);
bookingRouter.get('/bookings/me', authenticate, requireRole('customer'), listCustomerBookingsHandler);
bookingRouter.post('/bookings', createBookingHandler);
bookingRouter.post('/payments/process', processPaymentHandler);
