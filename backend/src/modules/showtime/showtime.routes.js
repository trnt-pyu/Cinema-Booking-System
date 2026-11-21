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
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';

export const showtimeRouter = Router();

// Public Showtime & Pricing APIs
showtimeRouter.get('/showtimes', listShowtimesHandler);
showtimeRouter.get('/showtimes/:id', getShowtimeByIdHandler);
showtimeRouter.get('/prices', listPricesHandler);

// Management APIs (Admin / Manager) – Manager bị giới hạn theo cinemaId trong JWT
const staffManagement = [authenticate, requireRole('admin', 'manager')];
showtimeRouter.post('/showtimes', ...staffManagement, createShowtimeHandler);
showtimeRouter.patch('/showtimes/:id/status', ...staffManagement, updateShowtimeStatusHandler);
showtimeRouter.patch('/showtimes/:id', ...staffManagement, updateShowtimeHandler);

showtimeRouter.post('/prices', ...staffManagement, createPriceHandler);
showtimeRouter.patch('/prices/:id', ...staffManagement, updatePriceHandler);
