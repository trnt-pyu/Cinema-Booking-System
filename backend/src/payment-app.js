import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {
  paymentLogger as defaultLogger,
  captureRouterErrors,
  requestLogging,
  safeErrorMetadata,
} from './config/security-logger.js';
import {
  corsOptions,
  createRateLimiter,
  trustedOrigin,
} from './middleware/api-hardening.js';
import { loadProxyPolicy } from './middleware/proxy-policy.js';
import { paymentRouter } from './modules/payment/payment.routes.js';
import { paymentRefundRouter } from './modules/payment/payment.refund.routes.js';
import { createPaymentCancellationRouter } from './modules/payment/payment.cancellation.routes.js';
import { createPaymentHistoryRouter } from './modules/payment/payment.history.routes.js';

export const trustedPaymentOrigin = trustedOrigin;

export function createPaymentApp({
  database,
  coreClient,
  jwtSecret,
  bookingAccessTokenSecret,
  paymentSimulatorEnabled,
  internalApiKey,
  internalHmacSecret,
  c10PaymentOwnershipEnabled = process.env.C10_PAYMENT_OWNERSHIP_ENABLED === 'true',
  logger = defaultLogger,
  proxyEnv = process.env,
  securityOptions = {},
} = {}) {
  const app = express();
  app.locals.db = database;
  app.locals.coreClient = coreClient;
  app.locals.jwtSecret = jwtSecret;
  app.locals.bookingAccessTokenSecret = bookingAccessTokenSecret;
  app.locals.paymentSimulatorEnabled = paymentSimulatorEnabled;
  app.locals.internalApiKey = internalApiKey;
  app.locals.internalHmacSecret = internalHmacSecret;
  app.locals.c10PaymentOwnershipEnabled = c10PaymentOwnershipEnabled;

  app.disable('x-powered-by');
  app.set('trust proxy', loadProxyPolicy(proxyEnv).trust);
  app.use(requestLogging(logger));
  app.use(helmet());
  app.use(cors(corsOptions(trustedPaymentOrigin(proxyEnv))));
  app.use(
    '/api/v1/payments',
    createRateLimiter({
      limit: 600,
      windowMs: 60000,
      ...securityOptions.payment,
    }),
  );
  app.use([
    '/internal/v1/payments/cancellation-reservations',
    '/internal/v1/payments/cancellation-refunds',
    '/internal/v1/payments/booking-history',
  ], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, createRateLimiter({
    limit: 600,
    windowMs: 60000,
    ...securityOptions.internalCancellation,
  }));
  app.use('/internal/v1', captureRouterErrors(
    createPaymentCancellationRouter(securityOptions.internalCancellation), '/internal/v1',
  ));
  app.use('/internal/v1', captureRouterErrors(createPaymentHistoryRouter(securityOptions.internalCancellation), '/internal/v1'));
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
    if (error?.type === 'charset.unsupported' || error?.type === 'encoding.unsupported') {
      res.set('Cache-Control', 'no-store');
      return res.status(415).json({
        error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported media type.', details: null },
      });
    }
    return next(error);
  });
  app.use(
    '/internal/v1',
    captureRouterErrors(paymentRefundRouter, '/internal/v1'),
  );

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
  api.use(captureRouterErrors(paymentRouter, '/api/v1'));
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
    (req.log || logger).error(
      { event: 'payment_request_failed', ...safeErrorMetadata(error) },
      'unexpected payment request failure',
    );
    return res.status(500).json({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null },
    });
  });
  return app;
}
