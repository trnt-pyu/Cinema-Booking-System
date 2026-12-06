import { setTimeout, clearTimeout, setInterval, clearInterval } from 'node:timers';

export const NOTIFICATION_SHUTDOWN_GRACE_MS = 30000;
export function validateNotificationRateLimit(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 6000) {
    throw new Error('Invalid D11_INTERNAL_RATE_LIMIT_PER_MINUTE');
  }
  return value;
}
export function readNotificationRateLimit(env = process.env) {
  const raw = env.D11_INTERNAL_RATE_LIMIT_PER_MINUTE;
  if (raw === undefined) return 600;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,3}$/.test(raw)) {
    throw new Error('Invalid D11_INTERNAL_RATE_LIMIT_PER_MINUTE');
  }
  return validateNotificationRateLimit(Number(raw));
}

// Stop accepting connections and drain active requests before closing SMTP/DB.
// Forced socket closure does not establish whether delivery succeeded.
export function drainNotificationServer(server, graceMs = NOTIFICATION_SHUTDOWN_GRACE_MS) {
  if (!Number.isSafeInteger(graceMs) || graceMs < 1 || graceMs > NOTIFICATION_SHUTDOWN_GRACE_MS) {
    throw new Error('Invalid Notification shutdown grace');
  }
  return new Promise((resolve, reject) => {
    let forced = false;
    // A request may become an idle keep-alive socket after server.close().
    // Sweep idle connections while draining rather than waiting for the force deadline.
    const sweep = setInterval(() => server.closeIdleConnections?.(), 25);
    const timer = setTimeout(() => {
      forced = true;
      server.closeAllConnections();
    }, graceMs);
    server.close(error => {
      clearTimeout(timer);
      clearInterval(sweep);
      if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
      else resolve(Object.freeze({ forced }));
    });
    server.closeIdleConnections?.();
  });
}
