import { Router } from 'express';
import {
  listShowtimesHandler,
  getShowtimeByIdHandler,
  createShowtimeHandler,
  updateShowtimeHandler,
  updateShowtimeStatusHandler,
  listPricesHandler,
  createPriceHandler,
  updatePriceHandler,
} from './showtime.controller.js';

export const showtimeRouter = Router();

// Public Showtime & Pricing APIs
showtimeRouter.get('/showtimes', listShowtimesHandler);
showtimeRouter.get('/showtimes/:id', getShowtimeByIdHandler);
showtimeRouter.get('/prices', listPricesHandler);

// Management APIs (Admin / Manager)
showtimeRouter.post('/showtimes', createShowtimeHandler);
showtimeRouter.patch('/showtimes/:id/status', updateShowtimeStatusHandler);
showtimeRouter.patch('/showtimes/:id', updateShowtimeHandler);

showtimeRouter.post('/prices', createPriceHandler);
showtimeRouter.patch('/prices/:id', updatePriceHandler);
