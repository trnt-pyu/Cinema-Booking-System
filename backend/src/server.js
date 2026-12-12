import { loadServiceIdentity } from './security/service-token.js';
import { createApp } from './app.js';
import { createCoreShutdown } from './core-shutdown.js';
import { createRecoveryWorker } from './core-recovery-worker.js';
import { db } from './config/db.js';
import { logger, safeErrorMetadata } from './config/security-logger.js';
import { createPaymentRefundClient } from './modules/booking/payment-refund.client.js';
import { createPaymentCancellationClient } from './modules/booking/payment-cancellation.client.js';
import { createCancellationNotifier } from './modules/notification/cancellation.notifier.js';
import {
  reconcileCancellationNotifications,
  reconcilePendingCancellations,
} from './modules/booking/booking.cancellation.service.js';
import { assertPasswordConfigForProduction, assertUserJwtSecretForProduction } from './config/auth.js';

assertUserJwtSecretForProduction();
assertPasswordConfigForProduction();
const serviceIdentity = loadServiceIdentity('core-service');
const app = createApp({ database: db });
app.locals.serviceIdentity = serviceIdentity;
const workers = [];
const notifier = createCancellationNotifier({ businessNotifications: app.locals.businessNotifications });
if (notifier.transport !== 'rest') app.set('cancellationNotifier', notifier);
workers.push(createRecoveryWorker({
  recover: () => reconcileCancellationNotifications(db, notifier),
  onError: (error) => logger.warn({
    event: 'cancellation_notification_reconciliation_failed',
    ...safeErrorMetadata(error),
  }),
}));
try {
  const createClient = process.env.C10_PAYMENT_OWNERSHIP_ENABLED === 'true'
    ? createPaymentCancellationClient : createPaymentRefundClient;
  const refundClient = createClient({ serviceIdentity });
  app.set('paymentRefundClient', refundClient);
  workers.push(createRecoveryWorker({
    recover: () => reconcilePendingCancellations(db, refundClient),
    onError: (error) => logger.warn({
      event: 'cancellation_reconciliation_failed',
      ...safeErrorMetadata(error),
    }),
  }));
} catch (error) {
  logger.warn({ event: 'cancellation_runtime_unconfigured', ...safeErrorMetadata(error) });
}
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => {
  logger.info({ event: 'server_started', port });
});

server.on('error', async (error) => {
  logger.error({ event: 'server_startup_failed', ...safeErrorMetadata(error) });
  await db.destroy().catch(() => {});
  process.exitCode = 1;
});

const shutdown = createCoreShutdown({
  server,
  delivery: app.locals.issuedTicketDelivery,
  database: db,
  logger,
  workers,
});
function handleShutdown(signal) {
  void shutdown(signal).then(() => {
    process.exitCode = 0;
  }, () => {
    process.exitCode = 1;
  });
}
process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
