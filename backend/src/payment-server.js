import { loadServiceIdentity } from './security/service-token.js';
import { clearInterval, setInterval } from 'node:timers';
import { createPaymentApp } from './payment-app.js';
import { createDatabase } from './config/db.js';
import { createCorePaymentClient } from './modules/payment/core-client.js';
import { reconcilePendingPaymentConfirmations } from './modules/payment/payment.service.js';
import { paymentLogger as logger, safeErrorMetadata } from './config/security-logger.js';

const serviceIdentity = loadServiceIdentity('payment-service');
const db = createDatabase(logger);
const coreClient = createCorePaymentClient({ logger, serviceIdentity });
const app = createPaymentApp({
  database: db,
  coreClient,
  logger,
});
app.locals.serviceIdentity = serviceIdentity;
const port = Number(process.env.PORT) || 3001;
const server = app.listen(port, '0.0.0.0', () => {
  logger.info({ event: 'payment_server_started', port });
});
let reconciliationRunning = false;
const reconciliationTimer = setInterval(async () => {
  if (reconciliationRunning) return;
  reconciliationRunning = true;
  try {
    await reconcilePendingPaymentConfirmations(db, coreClient);
  } catch (error) {
    logger.error(
      { event: 'payment_reconciliation_failure', ...safeErrorMetadata(error) },
      'payment reconciliation failed',
    );
  } finally {
    reconciliationRunning = false;
  }
}, 5000);
reconciliationTimer.unref();
void reconcilePendingPaymentConfirmations(db, coreClient).catch((error) => {
  logger.error(
    { event: 'payment_reconciliation_startup_failure', ...safeErrorMetadata(error) },
    'payment reconciliation startup failed',
  );
});

async function shutdown(signal) {
  logger.info({ event: 'payment_server_shutdown', signal });
  clearInterval(reconciliationTimer);
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
