// Stop new recovery ticks before closing HTTP. In-flight HTTP requests may
// still dispatch Ticket email until the HTTP server has actually closed.
export function createCoreShutdown({ server, delivery, database, logger, workers = [] }) {
  let shutdownPromise;
  return function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = Promise.resolve().then(async () => {
      logger.info({ event: 'server_shutdown', signal });
      const failures = [];
      let httpClosed = false;
      try {
        // A failed stop must not prevent other workers from stopping or draining.
        for (const worker of workers) {
          try { worker.stop(); } catch (error) { failures.push(error); }
        }
        try {
          await new Promise((resolve, reject) => {
            server.close(error => {
              if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
              else resolve();
            });
            try { server.closeIdleConnections?.(); }
            catch (error) { failures.push(error); }
          });
          httpClosed = true;
        } catch (error) { failures.push(error); }

        // Drain all registered tasks even on a failed stop/close. Do not let an
        // individual rejection shortcut waiting for the remaining tasks.
        const results = await Promise.allSettled([
          Promise.resolve().then(() => delivery.drain()),
          ...workers.map(worker => Promise.resolve().then(() => worker.drain())),
        ]);
        for (const result of results) {
          if (result.status === 'rejected') failures.push(result.reason);
        }

        // A failed HTTP close does not prove that active requests are gone.
        // Leave DB available to them; reject shutdown for supervisor recovery.
        if (httpClosed) {
          try { await database.destroy(); } catch (error) { failures.push(error); }
        }
        if (failures.length === 1) throw failures[0];
        if (failures.length > 1) throw new AggregateError(failures, 'Core shutdown failed');
      } catch (error) {
        logger.error({ event: 'server_shutdown_failed', httpClosed, failureCount: failures.length });
        throw error;
      }
    });
    return shutdownPromise;
  };
}
