// Stop accepting requests before draining post-commit Ticket email tasks.
// Repeated signals share the same shutdown promise and never close the DB twice.
export function createCoreShutdown({ server, delivery, database, logger }) {
  let shutdownPromise;
  return function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = Promise.resolve().then(async () => {
      logger.info({ event: 'server_shutdown', signal });
      try {
        try {
          await new Promise((resolve, reject) => {
            server.close(error => {
              if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
              else resolve();
            });
            server.closeIdleConnections?.();
          });
          await delivery.drain();
        } finally {
          await database.destroy();
        }
      } catch (error) {
        logger.error({ event: 'server_shutdown_failed' });
        throw error;
      }
    });
    return shutdownPromise;
  };
}
