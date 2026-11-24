import { Router } from 'express';
import { createBookingHandler, listShowtimeSeatsHandler } from './booking.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', listShowtimeSeatsHandler);
bookingRouter.post('/bookings', createBookingHandler);
