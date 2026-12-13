// Bounded fixed-window store for express-rate-limit. Adapted from the independently
// tested D13 store. No background timer or eviction of active quota keys.
export class RateStoreCapacityError extends Error {}
export class BoundedRateStore {
  constructor({ maxKeys = 10000, now = Date.now } = {}) {
    if (!Number.isSafeInteger(maxKeys) || maxKeys < 1 || typeof now !== 'function') {
      throw new Error('Invalid rate limit store config');
    }
    this.maxKeys = maxKeys;
    this.now = now;
    this.buckets = new Map();
    this.lastSweep = -Infinity;
    this.localKeys = true;
  }
  init({ windowMs }) { this.windowMs = windowMs; }
  increment(key) {
    const time = this.now();
    if (!Number.isFinite(time)) throw new Error('Invalid rate limit clock');
    if (time - this.lastSweep >= Math.min(this.windowMs, 1000)) {
      for (const [name, bucket] of this.buckets) if (bucket.until <= time) this.buckets.delete(name);
      this.lastSweep = time;
    }
    let bucket = this.buckets.get(key);
    if (bucket && bucket.until <= time) { this.buckets.delete(key); bucket = undefined; }
    if (!bucket) {
      if (this.buckets.size >= this.maxKeys) throw new RateStoreCapacityError('Rate limit store capacity reached');
      bucket = { count: 0, until: time + this.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count++;
    return { totalHits: bucket.count, resetTime: new Date(bucket.until) };
  }
  decrement(key) {
    const bucket = this.buckets.get(key);
    if (bucket && bucket.count > 0) bucket.count--;
  }
  resetKey(key) { this.buckets.delete(key); }
  resetAll() { this.buckets.clear(); this.lastSweep = -Infinity; }
}
