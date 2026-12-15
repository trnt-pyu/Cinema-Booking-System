import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import yaml from 'js-yaml';
import { createApp } from '../src/app.js';
import { createPaymentApp } from '../src/payment-app.js';

// Every Core Service operation in docs/openapi.yaml must reach a real route. An operation that
// falls through to the 404 "endpoint not found" handler means the contract and the code disagree.
// This does not read the request or response schemas, and it cannot find routes missing from OpenAPI.
const SPEC = readFileSync(new URL('../../docs/openapi.yaml', import.meta.url), 'utf8');
const NOT_FOUND = 'Không tìm thấy endpoint.';
const UUID = '11111111-1111-4111-8111-111111111111';

// Documented but not served by the Core Service on this commit. An entry that starts to work fails
// the "still missing" test below, so the list cannot go stale.
const KNOWN_GAPS = {};

function operations() {
  const found = [];
  let path = null;
  for (const line of SPEC.split('\n')) {
    const pathMatch = /^ {2}(\/\S+):\s*$/.exec(line);
    if (pathMatch) path = pathMatch[1];
    else if (/^\S/.test(line)) path = null;
    const methodMatch = path && /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
    if (methodMatch) found.push({ method: methodMatch[1], path });
  }
  // Payment Service (own app) and /internal/v1 are not served by createApp.
  return found.filter(({ path: p }) => p.startsWith('/api/v1') && !p.startsWith('/api/v1/payments'));
}

async function reachesRoute(app, { method, path }) {
  const url = path.replace(/\{[^}]+\}/g, UUID);
  const response = await request(app)[method](url).set('Origin', 'http://localhost:5173').send({});
  return response.status === 404 && response.body?.error?.message === NOT_FOUND ? false : response.status;
}

describe('OpenAPI contract against the Core Service routes', () => {
  const app = createApp({ database: () => { throw new Error('no database in this test'); }, helmetOptions: false });
  const spec = operations();

  it('can tell a missing route from an existing one (probe check)', async () => {
    for (const method of ['get', 'post', 'patch', 'delete']) {
      expect(await reachesRoute(app, { method, path: '/api/v1/not-in-the-contract' })).toBe(false);
    }
    expect(await reachesRoute(app, { method: 'get', path: '/api/v1/cinemas' })).not.toBe(false);
  });

  it('reads the operations from the spec', () => {
    expect(spec.length).toBeGreaterThan(40);
    expect(spec).toContainEqual({ method: 'post', path: '/api/v1/auth/login' });
    expect(spec).toContainEqual({ method: 'post', path: '/api/v1/bookings/{id}/cancel' });
  });

  describe('OpenAPI C-10 Payment ownership contract', () => {
    it('documents both internal operations and serves them behind authentication', async () => {
      const spec = yaml.load(SPEC);
      const app = createPaymentApp({ internalApiKey: 'payment-cancellation-test-key-at-least-32-bytes' });
      for (const [operation, path] of Object.entries({
        reserve: '/internal/v1/payments/cancellation-reservations',
        refund: '/internal/v1/payments/cancellation-refunds',
      })) {
        const definition = spec.paths[path]?.post;
        expect(definition).toBeDefined();
        expect(spec['x-c10-ownership'].operations[operation].path).toBe(path);
        expect(definition.responses['200']).toBeDefined();
        expect(definition.responses['202']).toBeDefined();
        const response = await request(app).post(path).send({});
        expect(response.status).toBe(401);
        expect(response.headers['cache-control']).toBe('no-store');
      }
      expect(spec['x-c10-ownership'].operations.refund.request.required)
        .toEqual(expect.arrayContaining(['bookingId', 'intentId', 'paymentId', 'amountVnd', 'reservationVersion']));
    });
  });

  it('serves every documented operation except the listed gaps', async () => {
    const missing = [];
    for (const operation of spec) {
      const key = `${operation.method.toUpperCase()} ${operation.path}`;
      if (key in KNOWN_GAPS) continue;
      const status = await reachesRoute(app, operation);
      if (status === false || status === 429) missing.push(`${key} -> ${status === false ? '404 endpoint not found' : status}`);
    }
    expect(missing).toEqual([]);
  });

  it('still lacks every listed gap', async () => {
    for (const key of Object.keys(KNOWN_GAPS)) {
      const [method, path] = key.split(' ');
      expect(await reachesRoute(app, { method: method.toLowerCase(), path }), `${key} now exists: remove it from KNOWN_GAPS`).toBe(false);
    }
  });
});
