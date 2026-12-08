// Stop accepting requests before draining post-commit Ticket email tasks.
// Repeated signals share the same shutdown promise and never close the DB twice.
export function createCoreShutdown({ server, delivery, database, logger, workers = [] }) {
  let shutdownPromise;
  return function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = Promise.resolve().then(async () => {
      logger.info({ event: 'server_shutdown', signal });
      try {
        try {
          // Stop new recovery work before closing HTTP; an active request may still dispatch mail.
          for (const worker of workers) worker.stop();
          await new Promise((resolve, reject) => {
            server.close(error => {
              if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
              else resolve();
            });
            server.closeIdleConnections?.();
          });
          const results = await Promise.allSettled([
            Promise.resolve().then(() => delivery.drain()),
            ...workers.map(worker => Promise.resolve().then(() => worker.drain())),
          ]);
          const failure = results.find(result => result.status === 'rejected');
          if (failure) throw failure.reason;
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
