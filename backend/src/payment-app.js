import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { paymentRouter } from './modules/payment/payment.routes.js';
import { paymentRefundRouter } from './modules/payment/payment.refund.routes.js';

export function trustedPaymentOrigin(env = process.env) {
  const value = env.FRONTEND_ORIGIN
    || (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid FRONTEND_ORIGIN');
  }
  if (
    !['http:', 'https:'].includes(url.protocol)
    || value !== url.origin
  ) {
    throw new Error('Invalid FRONTEND_ORIGIN');
  }
  const stagingLoopback = env.STAGING_LOCAL === 'true'
    && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    env.NODE_ENV === 'production'
    && url.protocol !== 'https:'
    && !stagingLoopback
  ) {
    throw new Error('Production FRONTEND_ORIGIN requires HTTPS');
  }
  return url.origin;
}

export function createPaymentApp({
  database,
  coreClient,
  jwtSecret,
  bookingAccessTokenSecret,
  paymentSimulatorEnabled,
  internalApiKey,
} = {}) {
  const app = express();
  app.locals.db = database;
  app.locals.coreClient = coreClient;
  app.locals.jwtSecret = jwtSecret;
  app.locals.bookingAccessTokenSecret = bookingAccessTokenSecret;
  app.locals.paymentSimulatorEnabled = paymentSimulatorEnabled;
  app.locals.internalApiKey = internalApiKey;

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin: trustedPaymentOrigin(),
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use((error, _req, res, next) => {
    if (error?.type === 'entity.parse.failed') {
      res.set('Cache-Control', 'no-store');
      return res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'Invalid JSON body.', details: null },
      });
    }
    if (error?.type === 'entity.too.large') {
      res.set('Cache-Control', 'no-store');
      return res.status(413).json({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.', details: null },
      });
    }
    return next(error);
  });
  app.use(paymentRefundRouter);

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'cinema-payment', phase: 'foundation' });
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
  api.use(paymentRouter);
  app.use('/api/v1', api);
  app.use((_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(404).json({
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: 'Endpoint not found.',
        details: null,
      },
    });
  });
  app.use((error, req, res, _next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.set('Cache-Control', 'no-store');
    if (req.log?.error) {
      req.log.error({ event: 'payment_request_failed' }, 'unexpected payment request failure');
    } else {
      console.error('Payment request failed:', error?.name || 'INTERNAL_SERVER_ERROR');
    }
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  });
  return app;
}
