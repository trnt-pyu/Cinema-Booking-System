import { Buffer } from 'node:buffer';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/user/user.routes.js';
import { adminUserRouter } from './modules/user/admin-user.routes.js';
import { cinemaRouter } from './modules/cinema/cinema.routes.js';
import { movieRouter } from './modules/movie/movie.routes.js';
import { showtimeRouter } from './modules/showtime/showtime.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { paymentConfirmationRouter } from './modules/booking/payment-confirmation.routes.js';
import { ticketRouter } from './modules/ticket/ticket.routes.js';
import { checkinNoStore } from './modules/ticket/ticket.checkin.controller.js';
import { reportRouter } from './modules/report/report.routes.js';

export function createApp({ database } = {}) {
  const app = express();

  app.locals.db = database;

  if (database) {
    app.set('database', database);
  }

  app.disable('x-powered-by');
  app.use(helmet());
  // D-07 cache policy must also cover requests rejected before route authentication.
  app.use([
    '/api/v1/tickets/check-in',
    '/api/v1/check-in/showtimes',
    '/api/v1/showtimes/:id/attendees',
  ], checkinNoStore);
  app.use(['/api/v1/admin/users', '/api/v1/users/me'], (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173', credentials: true }));
  // Preserve exact raw bytes for D-09 callback signature verification.
  app.use(express.json({
    limit: '100kb',
    verify: (req, _res, buffer) => {
      req.rawBody = Buffer.from(buffer);
    },
  }));
  // The parser may attach the raw body and credential-bearing messages to errors.
  // Return a fixed response without logging any part of the parser error/request.
  app.use((error, _req, res, next) => {
    if (error?.type === 'entity.parse.failed') {
      res.set('Cache-Control', 'no-store');
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Dữ liệu JSON không hợp lệ.', details: null } });
    }
    if (error?.type === 'entity.too.large') {
      res.set('Cache-Control', 'no-store');
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên quá lớn.', details: null } });
    }
    return next(error);
  });

  app.use(paymentConfirmationRouter);

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'core-service', phase: 'foundation' });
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
  api.use(adminUserRouter);
  api.use(cinemaRouter);
  api.use(movieRouter);
  api.use(showtimeRouter);
  api.use(bookingRouter);
  api.use(ticketRouter);
  api.use(reportRouter);
  app.use('/api/v1', api);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Không tìm thấy endpoint.', details: null } });
  });
  app.use((error, req, res, _next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.set('Cache-Control', 'no-store');
    // Never serialize raw errors, SQL, request bodies, OTP, QR, JWT or secrets.
    if (req.log?.error) {
      req.log.error({ event: 'request_failed' }, 'unexpected request failure');
    } else {
      console.error('Request failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    }
    res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null } });
  });
  return app;
}
