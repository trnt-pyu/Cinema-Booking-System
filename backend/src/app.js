import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { logger as defaultLogger, requestLogging } from './config/security-logger.js';
import { trustedOrigin, corsOptions, coreApiLimiter, createRateLimiter } from './middleware/api-hardening.js';

import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/user/user.routes.js';
import { cinemaRouter } from './modules/cinema/cinema.routes.js';
import { movieRouter } from './modules/movie/movie.routes.js';
import { showtimeRouter } from './modules/showtime/showtime.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { ticketRouter } from './modules/ticket/ticket.routes.js';
import { reportRouter } from './modules/report/report.routes.js';

export function createApp({ database, logger = defaultLogger, securityOptions = {} } = {}) {
  const app = express();

  app.locals.db = database;

  if (database) {
    app.set('database', database);
  }
  
  const origin = trustedOrigin();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(requestLogging(logger));
  app.use(helmet());
  app.use((_req, res, next) => { res.vary('Origin'); next(); });
  app.use(cors(corsOptions(origin)));
  app.use('/api/v1', coreApiLimiter(securityOptions.api));
  const loginLimit = createRateLimiter({ limit: 30, windowMs: 15 * 60 * 1000, ...securityOptions.login });
  app.use('/api/v1/auth/login', (req, res, next) => req.method === 'POST' ? loginLimit(req, res, next) : next());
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

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy endpoint.' } });
  });
  app.use((error, _req, res, _next) => {
    if (res.headersSent) { res.destroy(); return; }
    res.set('Cache-Control', 'no-store');
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Dữ liệu JSON không hợp lệ.' } });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên quá lớn.' } });
    // Never serialize raw errors, SQL, request data or error messages.
    (_req.log || logger).error({ event: 'request_failed' }, 'unexpected request failure');
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' } });
  });
  return app;
}
