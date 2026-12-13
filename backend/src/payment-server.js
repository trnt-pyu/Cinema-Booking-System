import { loadServiceIdentity } from './security/service-token.js';
import { createPaymentApp } from './payment-app.js';
import { createDatabase } from './config/db.js';
import { createCorePaymentClient } from './modules/payment/core-client.js';
import { paymentLogger as logger } from './config/security-logger.js';
import { createPaymentReconciliationRunner } from './payment-reconciliation-runner.js';
import { createPaymentShutdown } from './payment-shutdown.js';
import { assertUserJwtSecretForProduction } from './config/auth.js';

assertUserJwtSecretForProduction();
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
const reconciliation = createPaymentReconciliationRunner({ database: db, coreClient, logger });
reconciliation.start();

const shutdown = createPaymentShutdown({ server, reconciliation, database: db, logger });
async function handleShutdown(signal) {
  try {
    await shutdown(signal);
    process.exit(0);
  } catch {
    process.exitCode = 1;
  }
}

process.on('SIGINT', () => { void handleShutdown('SIGINT'); });
process.on('SIGTERM', () => { void handleShutdown('SIGTERM'); });
