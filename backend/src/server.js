import { loadServiceIdentity } from './security/service-token.js';
import { clearInterval, setInterval } from 'node:timers';
import { createApp } from './app.js';
import { db } from './config/db.js';
import { logger, safeErrorMetadata } from './config/security-logger.js';
import { createPaymentRefundClient } from './modules/booking/payment-refund.client.js';
import { createCancellationNotifier } from './modules/notification/cancellation.notifier.js';
import {
  reconcileCancellationNotifications,
  reconcilePendingCancellations,
} from './modules/booking/booking.cancellation.service.js';

const serviceIdentity = loadServiceIdentity('core-service');
const app = createApp({ database: db });
app.locals.serviceIdentity = serviceIdentity;
let cancellationRefundClient;
const cancellationNotifier = createCancellationNotifier();
if (!cancellationNotifier.configured) {
  logger.warn({
    event: 'cancellation_notification_unavailable',
    reason: cancellationNotifier.reason || 'NOT_CONFIGURED',
  });
}
try {
  cancellationRefundClient = createPaymentRefundClient({ serviceIdentity });
} catch (error) {
  logger.warn({ event: 'cancellation_refund_unavailable', errorCode: error.code });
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

let cancellationRecoveryRunning = false;
const cancellationRecoveryTimer = setInterval(async () => {
  if (cancellationRecoveryRunning) return;
  cancellationRecoveryRunning = true;
  try {
    if (cancellationRefundClient) {
      await reconcilePendingCancellations(db, cancellationRefundClient);
    }
    await reconcileCancellationNotifications(db, cancellationNotifier);
  } catch (error) {
    logger.error(
      { event: 'cancellation_recovery_failure', ...safeErrorMetadata(error) },
      'cancellation recovery failed',
    );
  } finally {
    cancellationRecoveryRunning = false;
  }
}, 5000);
cancellationRecoveryTimer.unref();

async function shutdown(signal) {
  logger.info({ event: 'server_shutdown', signal });
  clearInterval(cancellationRecoveryTimer);
  server.close(async () => {
    try { await db.destroy(); process.exitCode = 0; } catch { logger.error({ event: 'server_shutdown_failed' }); process.exitCode = 1; }
  });
}
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
