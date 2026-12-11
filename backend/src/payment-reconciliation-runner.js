import { clearInterval, setInterval } from 'node:timers';
import { reconcilePendingPaymentConfirmations } from './modules/payment/payment.service.js';
import { safeErrorMetadata } from './config/security-logger.js';

export function createPaymentReconciliationRunner({
  database,
  coreClient,
  logger,
  reconcile = reconcilePendingPaymentConfirmations,
}) {
  let active;
  let timer;
  let stopped = false;

  function run(event) {
    if (stopped || active) return active;
    active = Promise.resolve()
      .then(() => reconcile(database, coreClient))
      .catch(error => {
        logger.error(
          { event, ...safeErrorMetadata(error) },
          'payment reconciliation failed',
        );
      })
      .finally(() => {
        active = undefined;
      });
    return active;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      void run('payment_reconciliation_failure');
    }, 5000);
    timer.unref();
    void run('payment_reconciliation_startup_failure');
  }

  async function stop() {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    await active;
  }

  return Object.freeze({ start, stop });
}
