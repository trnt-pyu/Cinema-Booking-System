import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { logger as defaultLogger, requestLogging } from './config/security-logger.js';
import { trustedOrigin, corsOptions, coreApiLimiter, createRateLimiter } from './middleware/api-hardening.js';
import { loadProxyPolicy, publicAuthGate } from './middleware/proxy-policy.js';

import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/user/user.routes.js';
import { cinemaRouter } from './modules/cinema/cinema.routes.js';
import { movieRouter } from './modules/movie/movie.routes.js';
import { showtimeRouter } from './modules/showtime/showtime.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { ticketRouter } from './modules/ticket/ticket.routes.js';
import { checkinNoStore } from './modules/ticket/ticket.checkin.controller.js';
import { reportRouter } from './modules/report/report.routes.js';

export function createApp({ database, helmetOptions, logger = defaultLogger, securityOptions = {}, proxyEnv = process.env } = {}) {
  const app = express();

  app.locals.db = database;

  if (database) {
    app.set('database', database);
  }

  app.disable('x-powered-by');
  const proxy = loadProxyPolicy(proxyEnv);
  app.set('trust proxy', proxy.trust);
  app.use(requestLogging(logger));
  if (helmetOptions !== false) app.use(helmet(helmetOptions));
  // D-07 cache policy must also cover requests rejected before route authentication.
  app.use([
    '/api/v1/tickets/check-in',
    '/api/v1/check-in/showtimes',
    '/api/v1/showtimes/:id/attendees',
  ], checkinNoStore);
  app.use((_req, res, next) => { res.vary('Origin'); next(); });
  app.use(cors(corsOptions(trustedOrigin())));
  app.use('/api/v1/auth', publicAuthGate(proxy));
  app.use('/api/v1', coreApiLimiter(securityOptions.api));
  const loginLimit = createRateLimiter({ limit: 30, windowMs: 15 * 60 * 1000, ...securityOptions.login });
  app.use('/api/v1/auth/login', (req, res, next) => req.method === 'POST' ? loginLimit(req, res, next) : next());
  app.use(express.json({ limit: '100kb' }));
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
  app.use((_error, req, res, _next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.set('Cache-Control', 'no-store');
    // Never serialize raw errors, SQL, request bodies, OTP, QR, JWT or secrets.
    (req.log || logger).error({ event: 'request_failed' }, 'unexpected request failure');
    res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null } });
  });
  return app;
}
