import { safeErrorMetadata } from './config/security-logger.js';

export function createPaymentShutdown({ server, reconciliation, database, logger }) {
  let shutdownPromise;
  return function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      logger.info({ event: 'payment_server_shutdown', signal });
      const closeServer = new Promise((resolve, reject) => {
        server.close(error => {
          if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
          else resolve();
        });
      });
      const results = await Promise.allSettled([closeServer, reconciliation.stop()]);
      const failures = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (failures.length) {
        const error = failures.length === 1
          ? failures[0]
          : new AggregateError(failures, 'Payment shutdown failed');
        logger.error(
          { event: 'payment_server_shutdown_failure', ...safeErrorMetadata(error) },
          'payment server shutdown failed',
        );
        throw error;
      }
      try {
        await database.destroy();
      } catch (error) {
        logger.error(
          { event: 'payment_server_shutdown_failure', ...safeErrorMetadata(error) },
          'payment server shutdown failed',
        );
        throw error;
      }
    })();
    return shutdownPromise;
  };
}
