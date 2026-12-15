import { Router } from 'express';
import {
  listShowtimesHandler,
  listManagementShowtimesHandler,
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
const adminOrManager = [authenticate, requireRole('admin', 'manager')];
showtimeRouter.get('/admin/showtimes', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, ...adminOrManager, listManagementShowtimesHandler);
showtimeRouter.post('/showtimes', ...adminOrManager, createShowtimeHandler);
showtimeRouter.patch('/showtimes/:id/status', ...adminOrManager, updateShowtimeStatusHandler);
showtimeRouter.patch('/showtimes/:id', ...adminOrManager, updateShowtimeHandler);

showtimeRouter.post('/prices', ...adminOrManager, createPriceHandler);
showtimeRouter.patch('/prices/:id', ...adminOrManager, updatePriceHandler);
