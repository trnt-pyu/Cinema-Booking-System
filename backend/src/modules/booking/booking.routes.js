import { Router } from 'express';
import { listShowtimeSeatsHandler } from './booking.controller.js';
import { notImplemented } from '../../utils/not-implemented.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', listShowtimeSeatsHandler);
bookingRouter.post('/bookings', notImplemented('booking'));
