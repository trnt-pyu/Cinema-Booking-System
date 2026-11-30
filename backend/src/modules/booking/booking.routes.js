import { Router } from 'express';
import { getShowtimeSeatsHandler } from './seat-map.controller.js';
import { createBookingHandler, releaseBookingHoldHandler } from './booking.controller.js';
import { optionalAuthenticate } from '../../middleware/auth.middleware.js';

export const bookingRouter = Router();

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  return next();
}

function strictAuthorization(req, res, next) {
  const header = req.headers.authorization;
  if (header === undefined || /^Bearer [^\s]+$/.test(header)) return next();
  return res.status(401).json({
    error: { code: 'UNAUTHORIZED', message: 'Thiếu access token hoặc token không hợp lệ.', details: null },
  });
}

bookingRouter.get('/showtimes/:id/seats', getShowtimeSeatsHandler);
bookingRouter.post('/bookings', noStore, strictAuthorization, optionalAuthenticate, createBookingHandler);
bookingRouter.delete('/bookings/:id/hold', noStore, strictAuthorization, optionalAuthenticate, releaseBookingHoldHandler);
