// Local, sequential read-only HTTP measurements; no credentials are needed.
import { performance } from 'node:perf_hooks';

const base = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const paths = ['/api/v1/cinemas', '/api/v1/cinemas?page=1&limit=10', '/api/v1/cinemas?page=1&limit=10&q=CineNova'];
console.log(`date=${new Date().toISOString()} base=${base} warmups=5 samples=50 percentile=nearest-rank`);
for (const path of paths) {
  const times = [];
  let body;
  for (let i = 0; i < 55; i++) {
    const start = performance.now();
    const response = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} at request ${i + 1}`);
    const contentType = response.headers.get('content-type') || '';
    if (!/^application\/json(?:\s*;|\s*$)/i.test(contentType)) throw new Error(`${path}: unexpected content-type ${contentType}`);
    body = await response.json();
    const elapsed = performance.now() - start;
    if (!Array.isArray(body.data) || body.data.length === 0) throw new Error(`${path}: expected a non-empty data array at request ${i + 1}`);
    if (i >= 5) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(p * times.length) - 1].toFixed(2);
  console.log(`${path} n=${times.length} items=${body.data.length} pagination=${JSON.stringify(body.pagination ?? null)} p50=${percentile(.5)}ms p95=${percentile(.95)}ms max=${times.at(-1).toFixed(2)}ms`);
}
