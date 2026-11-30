import { clearInterval, setInterval } from 'node:timers';
import { createPaymentApp } from './payment-app.js';
import { db } from './config/db.js';
import { createCorePaymentClient } from './modules/payment/core-client.js';
import { reconcilePendingPaymentConfirmations } from './modules/payment/payment.service.js';

const coreClient = createCorePaymentClient();
const app = createPaymentApp({
  database: db,
  coreClient,
});
const port = Number(process.env.PORT) || 3001;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Cinema Payment Service listening at http://localhost:${port}`);
});
let reconciliationRunning = false;
const reconciliationTimer = setInterval(async () => {
  if (reconciliationRunning) return;
  reconciliationRunning = true;
  try {
    await reconcilePendingPaymentConfirmations(db, coreClient);
  } catch (error) {
    console.error('PAYMENT_RECONCILIATION_ERROR', error?.code || 'UNKNOWN');
  } finally {
    reconciliationRunning = false;
  }
}, 5000);
reconciliationTimer.unref();
void reconcilePendingPaymentConfirmations(db, coreClient).catch((error) => {
  console.error('PAYMENT_RECONCILIATION_STARTUP_ERROR', error?.code || 'UNKNOWN');
});

async function shutdown(signal) {
  console.log(`${signal}: shutting down Payment Service`);
  clearInterval(reconciliationTimer);
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
