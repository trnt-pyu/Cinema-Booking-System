import { Router } from 'express';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { createBookingHandler, releaseBookingHoldHandler } from './booking.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', releaseBookingHoldHandler);
