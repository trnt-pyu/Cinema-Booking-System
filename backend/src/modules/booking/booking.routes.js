import { Router } from 'express';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { createBookingHandler, releaseBookingHoldHandler } from './booking.controller.js';
import { optionalAuthenticate } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', optionalAuthenticate, releaseBookingHoldHandler);
