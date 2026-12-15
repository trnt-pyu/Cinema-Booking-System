import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createRefundFaultProxy } from '../../docs/evidence/A-16/browser/refund-proxy.mjs';

const servers = [];
async function listen(server) {
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
const refund = '/internal/v1/payments/cancellation-refunds';

describe('local refund evidence proxy', () => {
  it('drops then forwards the exact JSON body, retains only fixed action labels and rejects unknown paths', async () => {
    let mode = 'drop';
    const seen = [];
    const upstreamPort = await listen(http.createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      seen.push({ path: req.url, body });
      res.writeHead(202, { 'Content-Type': 'application/json', 'Set-Cookie': 'fixture=never-forward' });
      res.end('{"status":"pending"}');
    }));
    const port = await listen(createRefundFaultProxy({ upstreamPort, readMode: () => mode }));
    const base = 'http://127.0.0.1:' + port;
    const post = () => fetch(base + refund, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"fixture":1}' });
    await expect(post()).rejects.toThrow();
    expect(seen).toEqual([]);
    mode = 'pass';
    const response = await post();
    expect(response.status).toBe(202);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.json()).toEqual({ status: 'pending' });
    expect(seen).toEqual([{ path: refund, body: '{"fixture":1}' }]);
    expect((await fetch(base + '/other?secret=not-in-evidence')).status).toBe(404);
    expect(await (await fetch(base + '/__log')).json()).toEqual([{ action: 'dropped' }, { action: 'forwarded' }]);
  });

  it('rejects non-JSON upstream content instead of reflecting HTML', async () => {
    const upstreamPort = await listen(http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<script>fixture</script>');
    }));
    const port = await listen(createRefundFaultProxy({ upstreamPort }));
    const response = await fetch('http://127.0.0.1:' + port + refund, { method: 'POST' });
    expect(response.status).toBe(502);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ error: 'INVALID_UPSTREAM' });
  });
});
