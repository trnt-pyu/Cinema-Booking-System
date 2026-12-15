import { setInterval, clearInterval } from 'node:timers';

// Integration helper for Core recovery loops. No timer overlap or work after stop;
// drain waits for the admitted recovery (including error reporting), not just timer clear.
export function createRecoveryWorker({
  recover, onError, intervalMs = 5000, schedule = setInterval, cancel = clearInterval,
} = {}) {
  if (typeof recover !== 'function' || typeof onError !== 'function' ||
      typeof schedule !== 'function' || typeof cancel !== 'function' ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2147483647) {
    throw new Error('Invalid recovery worker configuration');
  }
  let active = null;
  let stopped = false;
  function tick() {
    if (stopped || active) return;
    active = Promise.resolve()
      .then(recover)
      .catch(async error => {
        try { await onError(error); } catch { /* reporting must not create unhandled rejection */ }
      })
      .finally(() => { active = null; });
  }
  const timer = schedule(tick, intervalMs);
  timer?.unref?.();
  function stop() {
    if (stopped) return;
    stopped = true;
    cancel(timer);
  }
  return Object.freeze({
    stop,
    async drain() {
      try { stop(); } finally { await active; }
    },
  });
}
