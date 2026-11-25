import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/user/user.routes.js';
import { cinemaRouter } from './modules/cinema/cinema.routes.js';
import { movieRouter } from './modules/movie/movie.routes.js';
import { showtimeRouter } from './modules/showtime/showtime.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { paymentConfirmationRouter } from './modules/booking/payment-confirmation.routes.js';
import { ticketRouter } from './modules/ticket/ticket.routes.js';
import { reportRouter } from './modules/report/report.routes.js';

export function createApp({ database } = {}) {
  const app = express();

  app.locals.db = database;

  if (database) {
    app.set('database', database);
  }
  
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173', credentials: true }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'cinema-backend', phase: 'foundation' });
  });

  app.get('/api/v1/ready', async (_req, res) => {
    if (!database) {
      return res.status(503).json({ status: 'unavailable', database: 'not-configured' });
    }
    try {
      await database.raw('SELECT 1');
      return res.json({ status: 'ready', database: 'connected' });
    } catch {
      return res.status(503).json({ status: 'unavailable', database: 'disconnected' });
    }
  });

  const api = express.Router();
  api.use('/auth', authRouter);
  api.use(userRouter);
  api.use(cinemaRouter);
  api.use(movieRouter);
  api.use(showtimeRouter);
  api.use(bookingRouter);
  api.use(ticketRouter);
  api.use(reportRouter);
  app.use('/api/v1', api);
  app.use(paymentConfirmationRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy endpoint.' } });
  });
  app.use((error, _req, res, _next) => {
    console.error('Request failed:', error);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' } });
  });
  return app;
}
