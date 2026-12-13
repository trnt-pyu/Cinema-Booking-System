import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {publicCatalogCompression} from './middleware/public-compression.js';
import { logger as defaultLogger, requestLogging, safeErrorMetadata, captureRouterErrors } from './config/security-logger.js';
import { trustedOrigin, corsOptions, coreApiLimiter, createRateLimiter } from './middleware/api-hardening.js';
import { loadProxyPolicy, publicAuthGate } from './middleware/proxy-policy.js';

import { loadCoreNotificationClient, createBusinessNotificationAdapters } from './modules/notification/business-notification.js';
import { createIssuedTicketDispatcher } from './modules/notification/issued-ticket-delivery.js';
import { authRouter, createPasswordResetRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/user/user.routes.js';
import { adminUserRouter } from './modules/user/admin-user.routes.js';
import { cinemaRouter } from './modules/cinema/cinema.routes.js';
import { renderShareErrorPage } from './modules/share/share.render.js';
import { createShareRouter } from './modules/share/share.routes.js';
import { movieRouter } from './modules/movie/movie.routes.js';
import { showtimeRouter } from './modules/showtime/showtime.routes.js';
import { bookingRouter, createCancellationRouter } from './modules/booking/booking.routes.js';
import { paymentConfirmationRouter } from './modules/booking/payment-confirmation.routes.js';
import { createTicketRouter } from './modules/ticket/ticket.routes.js';
import { checkinNoStore } from './modules/ticket/ticket.checkin.controller.js';
import { reportRouter } from './modules/report/report.routes.js';
import { productRouter } from './modules/product/product.routes.js';

export function createApp({ database, helmetOptions, logger = defaultLogger, securityOptions = {}, proxyEnv = process.env, notificationClient = loadCoreNotificationClient() } = {}) {
  const app = express();

  app.locals.db = database;
  app.locals.businessNotifications = createBusinessNotificationAdapters(notificationClient);
  app.locals.issuedTicketDelivery = createIssuedTicketDispatcher(notificationClient, { logger });

  if (database) {
    app.set('database', database);
  }

  app.disable('x-powered-by');
  const proxy = loadProxyPolicy(proxyEnv);
  app.set('trust proxy', proxy.trust);
  app.use(requestLogging(logger));
  // Staging supplies its own outer Helmet policy; all other callers retain defaults.
  if (helmetOptions !== false) app.use(helmet(helmetOptions));
  app.use(publicCatalogCompression());
  const origin = trustedOrigin(proxyEnv);
  app.set('shareOrigin', proxyEnv.FRONTEND_ORIGIN ? origin : undefined);
  app.use('/share', createRateLimiter({
    limit: 600,
    windowMs: 60000,
    ...securityOptions.share,
    handler: (res, status, { message }) => res.status(status).type('html').send(renderShareErrorPage(message)),
  }));
  const contentSecurityPolicy = helmetOptions === false ? false : helmetOptions?.contentSecurityPolicy;
  app.use(captureRouterErrors(createShareRouter({ contentSecurityPolicy }), ''));
  // D-07 cache policy must also cover requests rejected before route authentication.
  app.use([
    '/api/v1/tickets/check-in',
    '/api/v1/check-in/showtimes',
    '/api/v1/showtimes/:id/attendees',
  ], checkinNoStore);
  app.use(['/api/v1/admin/users', '/api/v1/users/me', '/api/v1/admin/products'], (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use((_req, res, next) => { res.vary('Origin'); next(); });
  app.use(cors(corsOptions(origin)));
  app.use('/api/v1/auth', publicAuthGate(proxy));
  app.use('/api/v1', coreApiLimiter(securityOptions.api));
  const loginLimit = createRateLimiter({ limit: 30, windowMs: 15 * 60 * 1000, ...securityOptions.login });
  app.post('/api/v1/auth/login', loginLimit);
  app.post('/api/v1/auth/register', createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, ...securityOptions.register }));
  app.post('/api/v1/auth/verify-email', createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000, ...securityOptions.verifyEmail }));
  app.post('/api/v1/auth/forgot-password', createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, ...securityOptions.forgotPassword }));
  app.post('/api/v1/auth/reset-password', createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000, ...securityOptions.resetPassword }));
  app.post('/api/v1/bookings', createRateLimiter({ limit: 20, windowMs: 60000, ...securityOptions.booking }));
  app.post('/api/v1/bookings/:id/cancel', createRateLimiter({ limit: 20, windowMs: 60000, ...securityOptions.cancellation }));
  // C-06 must preserve exact signed bytes before the global JSON parser.
  app.use('/internal/v1', captureRouterErrors(paymentConfirmationRouter, '/internal/v1'));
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
    if (error?.type === 'charset.unsupported' || error?.type === 'encoding.unsupported') {
      res.set('Cache-Control', 'no-store');
      return res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Định dạng dữ liệu không được hỗ trợ.', details: null } });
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
  api.use('/auth', captureRouterErrors(createPasswordResetRouter({ forgotPassword: securityOptions.forgotPassword, resetPassword: securityOptions.resetPassword }), '/api/v1/auth'));
  api.use('/auth', captureRouterErrors(authRouter, '/api/v1/auth'));
  api.use(captureRouterErrors(userRouter, '/api/v1'));
  api.use(captureRouterErrors(adminUserRouter, '/api/v1'));
  api.use(captureRouterErrors(cinemaRouter, '/api/v1'));
  api.use(captureRouterErrors(movieRouter, '/api/v1'));
  api.use(captureRouterErrors(showtimeRouter, '/api/v1'));
  api.use(captureRouterErrors(createCancellationRouter(securityOptions.cancellation), '/api/v1'));
  api.use(captureRouterErrors(bookingRouter, '/api/v1'));
  api.use(captureRouterErrors(createTicketRouter({ checkin: securityOptions.checkin, ingress: securityOptions.checkinIngress, lookup: securityOptions.lookupIngress }), '/api/v1'));
  api.use(captureRouterErrors(reportRouter, '/api/v1'));
  api.use(captureRouterErrors(productRouter, '/api/v1'));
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
    (req.log || logger).error({ event: 'request_failed', ...safeErrorMetadata(error) }, 'unexpected request failure');
    res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi máy chủ.', details: null } });
  });
  return app;
}
