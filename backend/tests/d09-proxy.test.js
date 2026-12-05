import { describe, it, expect, vi } from 'vitest';
import { createServer, request as httpRequest } from 'node:http';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadProxyPolicy, publicAuthGate } from '../src/middleware/proxy-policy.js';

const origin = 'http://localhost:5173';
const listen = server => new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });
const close = server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
const call = (port, localAddress, forged) => new Promise((resolve, reject) => {
  const req = httpRequest({ hostname: '127.0.0.1', port, localAddress, method: 'POST', path: '/api/v1/auth/login', headers: { Origin: origin, 'Content-Type': 'application/json', 'Content-Length': 2, 'X-Forwarded-For': forged } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', reject); req.end('{}');
});

describe('D-09 trusted ingress and executable public Auth gate', () => {
  it('rejects wildcard, hop-count, CIDR and unsafe Auth enablement', () => {
    for (const x of ['*', '1', '0.0.0.0', '::', '10.0.0.0/8']) expect(() => loadProxyPolicy({ D09_PROXY_MODE: 'trusted', D09_TRUSTED_PROXY_IPS: x })).toThrow();
    expect(() => loadProxyPolicy({ NODE_ENV: 'production', D09_PUBLIC_AUTH_ENABLED: 'true' })).toThrow();
    expect(loadProxyPolicy({ NODE_ENV: 'production' }).publicAuth).toBe(false);
  });
  it('blocks public Auth before parsing when production gate is closed', async () => {
    const app = createApp({ proxyEnv: { NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://cinema.example' } });
    const response = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{');
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    const next = vi.fn(); publicAuthGate(loadProxyPolicy({ NODE_ENV: 'production', D09_PROXY_MODE: 'trusted', D09_TRUSTED_PROXY_IPS: '127.0.0.1', D09_PUBLIC_AUTH_ENABLED: 'true' }))({}, {}, next); expect(next).toHaveBeenCalledOnce();
  });
  it('uses independent client budgets through a real trusted proxy and ignores spoofing on direct untrusted sockets', async () => {
    const core = createServer(createApp({ proxyEnv: { D09_PROXY_MODE: 'trusted', D09_TRUSTED_PROXY_IPS: '127.0.0.1' }, securityOptions: { login: { limit: 2, windowMs: 60000 } } }));
    const corePort = await listen(core);
    const proxy = createServer((req, res) => {
      const headers = { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress }; // ingress overwrites inbound XFF
      const forward = httpRequest({ hostname: '127.0.0.1', port: corePort, localAddress: '127.0.0.1', path: req.url, method: req.method, headers }, upstream => { res.writeHead(upstream.statusCode, upstream.headers); upstream.pipe(res); });
      forward.on('error', () => { res.statusCode = 502; res.end(); }); req.pipe(forward);
    });
    try {
      const port = await listen(proxy);
      expect(await call(port, '127.0.0.2', '192.0.2.1')).toBe(400);
      expect(await call(port, '127.0.0.2', '192.0.2.2')).toBe(400);
      expect(await call(port, '127.0.0.2', '192.0.2.3')).toBe(429);
      expect(await call(port, '127.0.0.3', '192.0.2.1')).toBe(400);
      expect(await call(corePort, '127.0.0.2', '192.0.2.4')).toBe(429);
    } finally { await close(proxy); await close(core); }
  });
});
