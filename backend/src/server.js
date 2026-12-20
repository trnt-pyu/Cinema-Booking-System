import { loadServiceIdentity } from './security/service-token.js';
import { createApp } from './app.js';
import { createCoreShutdown } from './core-shutdown.js';
import { createRecoveryWorker } from './core-recovery-worker.js';
import { db } from './config/db.js';
import { readRestrictedRuntimeRole, preflightRestrictedRuntime } from './config/db-runtime-role.js';
import { inspectCancellationCutover } from './modules/booking/cancellation-cutover.js';
import { logger, safeErrorMetadata } from './config/security-logger.js';
import { createPaymentRefundClient } from './modules/booking/payment-refund.client.js';
import { createPaymentCancellationClient } from './modules/booking/payment-cancellation.client.js';
import { createPaymentHistoryClient } from './modules/booking/payment-history.client.js';
import { createCancellationNotifier } from './modules/notification/cancellation.notifier.js';
import {
  reconcileCancellationNotifications,
  reconcilePendingCancellations,
} from './modules/booking/booking.cancellation.service.js';

import { assertPasswordConfigForProduction, assertUserJwtSecretForProduction, assertVerificationPepperForProduction } from './config/auth.js';
import {assertAuthRuntimeBoundary} from './config/d12-auth-runtime.js';

assertUserJwtSecretForProduction();
assertPasswordConfigForProduction();
assertVerificationPepperForProduction();
assertAuthRuntimeBoundary('core-service');
const runtimeRole=readRestrictedRuntimeRole(process.env,'core-service');
const serviceIdentity = loadServiceIdentity('core-service');
if(runtimeRole){
  try{await preflightRestrictedRuntime(db,runtimeRole,inspectCancellationCutover)}
  catch{logger.error({event:'restricted_runtime_startup_blocked'});await db.destroy().catch(()=>{});throw new Error('Restricted Core startup blocked')}
}
const app = createApp({ database: db });
app.locals.serviceIdentity = serviceIdentity;
if(runtimeRole){
  try{app.locals.paymentHistory=createPaymentHistoryClient({serviceIdentity})}
  catch{await db.destroy().catch(()=>{});throw new Error('Restricted Core payment history transport unavailable')}
}
// Background Auth mail (password reset) settles after the HTTP answer; shutdown waits for it, then the DB is destroyed.
const workers = [{ stop() {}, drain: () => app.locals.authService?.drain?.() }];
const notifier = createCancellationNotifier({ businessNotifications: app.locals.businessNotifications });
if(runtimeRole&&notifier.transport!=='rest'){await db.destroy().catch(()=>{});throw new Error('Restricted Core requires Notification REST')}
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
  if(runtimeRole){for(const worker of workers)worker.stop();await Promise.allSettled(workers.map(worker=>worker.drain()));await db.destroy().catch(()=>{});throw new Error('Restricted Core cancellation transport unavailable')}
  logger.warn({ event: 'cancellation_runtime_unconfigured', ...safeErrorMetadata(error) });
}
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, process.env.D10_CLOUD_BIND_LOOPBACK === '1' ? '127.0.0.1' : '0.0.0.0', () => {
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
