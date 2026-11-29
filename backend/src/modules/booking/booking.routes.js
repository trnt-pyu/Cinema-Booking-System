import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', notImplemented('booking'));
