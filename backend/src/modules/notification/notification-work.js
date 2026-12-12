// Track handler promises, not sockets: SMTP/receipt work can outlive a disconnected client.
export function createNotificationWorkTracker({ maxActive = 64 } = {}) {
  if (!Number.isSafeInteger(maxActive) || maxActive < 1 || maxActive > 1024) throw new Error('Invalid Notification work capacity');
  let accepting = true;
  const active = new Set();
  return Object.freeze({
    run(task) {
      if (!accepting || active.size >= maxActive) return null;
      const pending = Promise.resolve().then(task);
      active.add(pending);
      // Observe both outcomes without creating an unhandled rejected finally promise.
      void pending.then(() => active.delete(pending), () => active.delete(pending));
      return pending;
    },
    stop() { accepting = false; },
    async drain() {
      accepting = false;
      await Promise.allSettled([...active]);
    },
  });
}

// Forced socket closure is NOT evidence of completed handler work.
export function createNotificationShutdown({ getServer, work, getTransport, getDatabase, drainServer, logger }) {
  let pending;
  return function shutdown() {
    if (!pending) pending = Promise.resolve().then(async () => {
      work.stop();
      const server = getServer();
      if (server) {
        try {
          const result = await drainServer(server);
          if (result.forced) logger.warn({ event: 'notification_shutdown_grace_exceeded' });
        } catch {
          // HTTP closure is unproven. Drain admitted work but leave resources available
          // for supervisor recovery rather than destroying a live database pool.
          await work.drain();
          throw new Error('Notification HTTP shutdown failed');
        }
      }
      await work.drain();
      const failures = [];
      try { await getTransport()?.close(); } catch { failures.push('transport'); }
      try { await getDatabase()?.destroy(); } catch { failures.push('database'); }
      if (failures.length) throw new Error('Notification resource shutdown failed');
    });
    return pending;
  };
}

// Register signal handlers before asynchronous startup. A stop during a DB/SMTP
// probe waits for that probe to settle; startup observes the stop before listen.
export function createNotificationLifecycle({ start, shutdown }) {
  let stopping = false;
  let startup, closing;
  return Object.freeze({
    run() {
      if (!startup) startup = Promise.resolve().then(() => {
        if (!stopping) return start(() => stopping);
      });
      return startup;
    },
    stop() {
      stopping = true;
      if (!closing) closing = Promise.resolve(startup).catch(() => {}).then(shutdown);
      return closing;
    },
  });
}
