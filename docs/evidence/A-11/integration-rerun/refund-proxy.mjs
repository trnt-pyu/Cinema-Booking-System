// Local fault injector for #117 browser evidence, never a production proxy.
// Core -> :3032 -> Payment :3031; drop refund before Payment receives it.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MODE_FILE = new URL('./proxy.mode', import.meta.url);
const mode = () => { try { return readFileSync(MODE_FILE, 'utf8').trim(); } catch { return 'pass'; } };
const routes = new Set([
  '/internal/v1/payments/cancellation-reservations',
  '/internal/v1/payments/cancellation-refunds',
  '/internal/v1/payments/refund',
  '/internal/v1/payments/booking-history',
]);
const refundRoutes = new Set(['/internal/v1/payments/cancellation-refunds', '/internal/v1/payments/refund']);
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };

export function createRefundFaultProxy({ upstreamPort = 3031, readMode = mode } = {}) {
  const log = [];
  const record = (action) => {
    if (log.length >= 1000) log.shift();
    log.push({ action });
  };
  return http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET' && req.url === '/__log') {
      res.end(JSON.stringify(log));
      return;
    }
    if (req.method !== 'POST' || !routes.has(req.url)) {
      res.statusCode = 404;
      res.end('{"error":"NOT_FOUND"}');
      return;
    }
    const isRefund = refundRoutes.has(req.url);
    if (isRefund && readMode() === 'drop') {
      record('dropped');
      req.socket.destroy();
      return;
    }
    if (isRefund) record('forwarded');
    const upstream = http.request({ host: '127.0.0.1', port: upstreamPort, path: req.url, method: 'POST', headers: req.headers }, (up) => {
      // Payment internal APIs are JSON-only. Never relay HTML, arbitrary upstream
      // response headers, redirects or cookies through this local test endpoint.
      if (!/^application\/json(?:\s*;|$)/i.test(up.headers['content-type'] || '') || (up.statusCode >= 300 && up.statusCode < 400)) {
        up.resume();
        res.statusCode = 502;
        res.end('{"error":"INVALID_UPSTREAM"}');
        return;
      }
      res.writeHead(up.statusCode, jsonHeaders);
      up.on('error', () => res.destroy());
      up.pipe(res);
    });
    upstream.setTimeout(15_000, () => upstream.destroy());
    upstream.on('error', () => {
      if (res.headersSent) res.destroy();
      else { res.statusCode = 502; res.end('{"error":"UPSTREAM_UNAVAILABLE"}'); }
    });
    req.on('aborted', () => upstream.destroy());
    req.pipe(upstream);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createRefundFaultProxy().listen(3032, '127.0.0.1');
}
