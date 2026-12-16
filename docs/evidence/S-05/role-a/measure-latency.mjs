// Local, sequential read-only HTTP measurements; no credentials are needed.
import { performance } from 'node:perf_hooks';
const base = 'http://127.0.0.1:5305';
const paths = ['/api/v1/cinemas', '/api/v1/cinemas?page=1&limit=10', '/api/v1/cinemas?page=1&limit=10&q=cinema'];
console.log(`date=${new Date().toISOString()} warmups=5 samples=50 percentile=nearest-rank`);
for (const path of paths) {
  const times = [];
  for (let i = 0; i < 55; i++) {
    const start = performance.now();
    const response = await fetch(base + path);
    await response.arrayBuffer();
    const elapsed = performance.now() - start;
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} at request ${i + 1}`);
    if (i >= 5) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(p * times.length) - 1].toFixed(2);
  console.log(`${path} n=${times.length} p50=${percentile(.5)}ms p95=${percentile(.95)}ms max=${times.at(-1).toFixed(2)}ms`);
}
