import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import { createPaymentRefundClient } from '../src/security/refund-client.js';
import { SERVICE_SCOPES, SERVICE_TOKEN_HEADER } from '../src/security/service-token.js';
import { testServiceIdentities } from './helpers/service-identities.js';

const apiKey = 'isolated-refund-transport-test-key-only';
const payload = Object.freeze({
  paymentId: '55555555-5555-4555-8555-555555555555',
  bookingId: '44444444-4444-4444-8444-444444444444',
  amountVnd: 85000,
  reason: 'Synthetic refund transport test',
});
const key = 'refund:' + payload.paymentId;
const route = '/internal/v1/payments/refund';
const keys = testServiceIdentities();
const servers = new Set();

async function listen(handler) {
  const server = createServer(handler);
  servers.add(server);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}
afterEach(async () => {
  await Promise.all([...servers].map(server => new Promise(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  })));
  servers.clear();
});
function make(baseUrl, overrides = {}) {
  return createPaymentRefundClient({
    baseUrl, internalApiKey: apiKey, serviceIdentity: keys.core, ...overrides,
  });
}
async function read(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

describe('createPaymentRefundClient — direct transport contract', () => {
  it('sends exact URL, POST, body, API key, Ed25519 scope and stable Idempotency-Key; fresh token each explicit call', async () => {
    const calls = [];
    const origin = await listen(async (req, res) => {
      try {
        const body = await read(req);
        const token = req.headers[SERVICE_TOKEN_HEADER.toLowerCase()];
        const identity = keys.payment.verify(token, SERVICE_SCOPES.refund);
        calls.push({
          path: req.url, method: req.method, body, identity,
          apiKeyMatches: req.headers['x-internal-api-key'] === apiKey,
          contentType: req.headers['content-type'],
          key: req.headers['idempotency-key'], token,
        });
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end('{"status":"pending"}');
      } catch {
        res.writeHead(401);
        res.end();
      }
    });
    const fetchImpl = vi.fn((...args) => globalThis.fetch(...args));
    const client = make(origin, { fetchImpl });
    for (let i = 0; i < 2; i++) {
      const response = await client.requestRefund(payload, key);
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ status: 'pending' });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(2);
    for (const [i, call] of calls.entries()) {
      expect(call.path).toBe(route);
      expect(call.method).toBe('POST');
      expect(call.body).toEqual(payload);
      expect(call.identity).toEqual({
        issuer: 'core-service', audience: 'payment-service', scope: SERVICE_SCOPES.refund,
      });
      expect(call.apiKeyMatches).toBe(true);
      expect(call.contentType).toBe('application/json');
      expect(call.key).toBe(key);
      const [url, options] = fetchImpl.mock.calls[i];
      expect(url).toBe(origin + route);
      expect(options.redirect).toBe('error');
      expect(options.signal.aborted).toBe(false);
    }
    // Compare booleans so a failing assertion does not print JWT values.
    expect(calls[0].token !== calls[1].token).toBe(true);
  });

  it('rejects missing/malformed paymentId and wrong/missing idempotency key before issue or fetch', async () => {
    const issue = vi.fn(() => { throw new Error('Unexpected signing'); });
    const fetchImpl = vi.fn(() => { throw new Error('Unexpected network'); });
    const client = make('http://127.0.0.1', { serviceIdentity: { issue }, fetchImpl });
    for (const [body, idempotency] of [
      [undefined, key], [null, key], [{}, key], [{ ...payload, paymentId: 123 }, key],
      [{ ...payload, paymentId: 'not-a-uuid' }, key],
      [{ ...payload, paymentId: '../refund' }, key],
      [payload, undefined], [payload, null], [payload, 'refund:other'],
      [payload, key + ' '], [payload, key + '\r\n'],
    ]) {
      await expect(client.requestRefund(body, idempotency)).rejects.toThrow('Invalid refund idempotency key');
    }
    expect(issue).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects invalid configuration at construction without reflecting URL or key contents', () => {
    for (const overrides of [
      { baseUrl: undefined }, { baseUrl: {} }, { internalApiKey: undefined },
      { internalApiKey: 123 }, { internalApiKey: '   ' },
      { serviceIdentity: {} }, { serviceIdentity: { issue: true } },
      { fetchImpl: null }, { fetchImpl: 123 },
      { timeoutMs: 0 }, { timeoutMs: -1 }, { timeoutMs: 30001 },
      { timeoutMs: 1.5 }, { timeoutMs: Infinity },
    ]) {
      expect(() => make('http://127.0.0.1', overrides)).toThrow('Payment refund transport configuration is invalid');
    }
    for (const url of ['not-a-url-sensitive-canary', 'file:///tmp/file', 'http://user:pass@127.0.0.1',
      'http://127.0.0.1/other', 'http://127.0.0.1/?query=secret', 'http://127.0.0.1/#fragment']) {
      expect(() => make(url)).toThrow(/^Payment refund transport URL is invalid$/);
    }
    for (const timeoutMs of [1, 30000]) expect(() => make('https://payment.example.invalid', { timeoutMs })).not.toThrow();
  });

  it.each([301, 302, 303, 307, 308])('refuses HTTP %i redirect without contacting destination or retrying', async status => {
    let destinationCalls = 0;
    const destination = await listen((_req, res) => { destinationCalls++; res.end(); });
    let sourceCalls = 0;
    const origin = await listen((req, res) => {
      sourceCalls++;
      req.resume();
      res.writeHead(status, { Location: destination + '/destination' });
      res.end();
    });
    const fetchImpl = vi.fn((...args) => globalThis.fetch(...args));
    await expect(make(origin, { fetchImpl }).requestRefund(payload, key)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sourceCalls).toBe(1);
    expect(destinationCalls).toBe(0);
  });

  it('times out when response headers never arrive; makes no automatic retry', async () => {
    let calls = 0;
    const origin = await listen(req => { calls++; req.resume(); });
    const fetchImpl = vi.fn((...args) => globalThis.fetch(...args));
    await expect(make(origin, { fetchImpl, timeoutMs: 1000 }).requestRefund(payload, key))
      .rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toBe(1);
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
  }, 10000);

  it('aborts an unfinished response body under the same deadline', async () => {
    let calls = 0;
    const origin = await listen((req, res) => {
      calls++;
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"status":');
    });
    const response = await make(origin, { timeoutMs: 1500 }).requestRefund(payload, key);
    expect(response.status).toBe(200);
    await expect(response.json()).rejects.toThrow();
    expect(calls).toBe(1);
  }, 10000);

  it('propagates network failure after the server receives the request, without retry', async () => {
    let calls = 0;
    const origin = await listen(async req => {
      calls++;
      try { await read(req); } finally { req.socket.destroy(); }
    });
    const fetchImpl = vi.fn((...args) => globalThis.fetch(...args));
    await expect(make(origin, { fetchImpl }).requestRefund(payload, key)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toBe(1);
  });

  it.each([400, 401, 404, 409, 422, 503])('returns HTTP %i response unchanged for C-10 outcome handling; no retry', async status => {
    const response = new globalThis.Response('{"error":{"code":"SYNTHETIC"}}', { status });
    const fetchImpl = vi.fn(async () => response);
    const result = await make('http://127.0.0.1', { fetchImpl }).requestRefund(payload, key);
    expect(result === response).toBe(true);
    expect(result.status).toBe(status);
    expect(await result.json()).toEqual({ error: { code: 'SYNTHETIC' } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not swallow or retry an injected network error', async () => {
    const failure = new Error('synthetic network failure');
    const fetchImpl = vi.fn(async () => { throw failure; });
    await expect(make('http://127.0.0.1', { fetchImpl }).requestRefund(payload, key)).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
