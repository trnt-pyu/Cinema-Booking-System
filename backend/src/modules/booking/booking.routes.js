import { Router } from 'express';
import { notImplemented } from '../../utils/not-implemented.js';

export const bookingRouter = Router();

bookingRouter.get('/showtimes/:id/seats', notImplemented('booking'));
bookingRouter.post('/bookings', notImplemented('booking'));
