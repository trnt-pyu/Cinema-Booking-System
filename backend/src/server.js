import { loadServiceIdentity } from './security/service-token.js';
import { createApp } from './app.js';
import { db } from './config/db.js';
import { logger, safeErrorMetadata } from './config/security-logger.js';
import { createPaymentRefundClient } from './modules/booking/payment-refund.client.js';
import { createCancellationNotifier } from './modules/notification/cancellation.notifier.js';
import { reconcilePendingCancellations } from './modules/booking/booking.cancellation.service.js';

const serviceIdentity = loadServiceIdentity('core-service');
const app = createApp({ database: db });
app.locals.serviceIdentity = serviceIdentity;
let cancellationTimer;
try {
  const refundClient = createPaymentRefundClient({ serviceIdentity });
  const notifier = createCancellationNotifier();
  app.set('paymentRefundClient', refundClient);
  app.set('cancellationNotifier', notifier);
  let reconciling = false;
  cancellationTimer = setInterval(() => {
    if (reconciling) return;
    reconciling = true;
    void reconcilePendingCancellations(db, refundClient, notifier)
      .catch((error) => logger.warn({
        event: 'cancellation_reconciliation_failed',
        ...safeErrorMetadata(error),
      }))
      .finally(() => { reconciling = false; });
  }, 5000);
  cancellationTimer.unref?.();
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

async function shutdown(signal) {
  logger.info({ event: 'server_shutdown', signal });
  clearInterval(cancellationTimer);
  server.close(async () => {
    try { await db.destroy(); process.exitCode = 0; } catch { logger.error({ event: 'server_shutdown_failed' }); process.exitCode = 1; }
  });
}
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
