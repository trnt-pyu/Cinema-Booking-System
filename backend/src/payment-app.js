import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { paymentRouter } from './modules/payment/payment.routes.js';

export function createPaymentApp({
  database,
  coreClient,
  jwtSecret,
  bookingAccessTokenSecret,
  paymentSimulatorEnabled,
} = {}) {
  const app = express();
  app.locals.db = database;
  app.locals.coreClient = coreClient;
  app.locals.jwtSecret = jwtSecret;
  app.locals.bookingAccessTokenSecret = bookingAccessTokenSecret;
  app.locals.paymentSimulatorEnabled = paymentSimulatorEnabled;

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }));
  app.use(express.json({ limit: '100kb' }));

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
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  });
  return app;
}
