import { setInterval, clearInterval } from 'node:timers';

// Integration helper for Core recovery loops. No timer overlap or work after stop;
// drain waits for the actual active recovery, not merely for the interval to be cleared.
export function createRecoveryWorker({
  recover, onError, intervalMs = 5000, schedule = setInterval, cancel = clearInterval,
}) {
  if (typeof recover !== 'function' || typeof onError !== 'function' ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new Error('Invalid recovery worker configuration');
  }
  let active = null;
  let stopped = false;
  function tick() {
    if (stopped || active) return;
    active = Promise.resolve()
      .then(recover)
      .catch(error => {
        try { onError(error); } catch { /* reporting must not create unhandled rejection */ }
      })
      .finally(() => { active = null; });
  }
  const timer = schedule(tick, intervalMs);
  timer.unref?.();
  function stop() {
    if (stopped) return;
    stopped = true;
    cancel(timer);
  }
  return Object.freeze({
    stop,
    async drain() {
      stop();
      await active;
    },
  });
}
