import { describe, expect, it } from 'vitest';
import { Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { testServiceIdentities } from './helpers/service-identities.js';
import { SERVICE_SCOPES as D12_SCOPES, SERVICE_TOKEN_HEADER as D12_HEADER } from '../src/security/service-token.js';
import { createApp } from '../src/app.js';
import { createPaymentApp } from '../src/payment-app.js';
import { createSecurityLogger } from '../src/config/security-logger.js';
import { createCorePaymentClient } from '../src/modules/payment/core-client.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
import { signRequestCorrelation, verifyRequestCorrelation } from '../src/security/request-correlation.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

const secret = 'synthetic-d09-correlation-signing-secret-32bytes';
const apiKey = 'synthetic-d09-correlation-api-key-32bytes';
const d12Keys = testServiceIdentities();
const bookingId = '44444444-4444-4444-8444-444444444444';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function capture(service) {
  const lines = [];
  const logger = createSecurityLogger(new Writable({ write(chunk, _encoding, done) {
    lines.push(String(chunk)); done();
  } }), service);
  return { logger, lines, records: () => lines.join('').trim().split('\n').filter(Boolean).map(JSON.parse) };
}
function core(logger) {
  const app = createApp({ logger });
  app.locals.internalApiKey = apiKey;
  app.locals.internalHmacSecret = secret;
  app.locals.serviceIdentity = d12Keys.core;
  return app;
}

describe('D-09 authenticated request correlation', () => {
  it('binds correlation proof to the exact envelope and request ID', () => {
    const id = randomUUID(); const signature = 'a'.repeat(64);
    const proof = signRequestCorrelation(secret, signature, id);
    expect(verifyRequestCorrelation(secret, signature, id, proof)).toBe(id);
    expect(verifyRequestCorrelation(secret, signature, randomUUID(), proof)).toBeNull();
    expect(verifyRequestCorrelation(secret, 'b'.repeat(64), id, proof)).toBeNull();
    expect(verifyRequestCorrelation(secret, signature, id, '0'.repeat(64))).toBeNull();
    expect(verifyRequestCorrelation(secret, signature, id, undefined)).toBeNull();
  });
  it('links an actual Payment HTTP request to Core while keeping separate local IDs', async () => {
    const c = capture('cinema-core'); const p = capture('cinema-payment');
    const server = core(c.logger).listen(0, '127.0.0.1');
    try {
      await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
      const coreClient = createCorePaymentClient({ baseUrl: `http://127.0.0.1:${server.address().port}`, internalApiKey: apiKey, internalSigningSecret: secret, serviceIdentity: d12Keys.payment, logger: p.logger });
      // No Core database: authenticate the real envelope and exercise the normal 503 handler.
      const payment = createPaymentApp({ database: () => { throw new Error('unexpected db call'); }, jwtSecret: TEST_JWT_SECRET, coreClient, logger: p.logger });
      const forged = randomUUID();
      const response = await request(payment).get(`/api/v1/payments/${bookingId}`)
        .set('Authorization', bearer({ role: 'customer' })).set('X-Request-Id', forged);
      expect(response.status).toBe(503);
      const id = response.headers['x-request-id']; expect(id).toMatch(uuid); expect(id).not.toBe(forged);
      expect(p.records().find(r => r.event === 'payment_core_request')).toMatchObject({ service: 'cinema-payment', reqId: id });
      const received = c.records().find(r => r.event === 'http_request' && r.route === '/internal/v1/bookings/:id/payment-access');
      expect(received).toMatchObject({ service: 'cinema-core', parentReqId: id, statusCode: 503 });
      expect(received.reqId).toMatch(uuid); expect(received.reqId).not.toBe(id);
      for (const value of [secret, apiKey, forged, bookingId]) expect([...p.lines, ...c.lines].join('')).not.toContain(value);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });
  it('ignores absent or forged correlation proofs without relaxing business HMAC', async () => {
    const c = capture('cinema-core'); const app = core(c.logger);
    const path = `/internal/v1/bookings/${bookingId}/payment-result`;
    const eventId = randomUUID(); const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ status: 'succeeded' }); const id = randomUUID();
    const signature = signInternalRequest({ body, eventId, timestamp, method: 'PATCH', path }, secret);
    const call = (sig, proof) => {
      const req = request(app).patch(path).set('Content-Type', 'application/json')
        .set('X-Internal-Api-Key', apiKey).set('X-Internal-Source', 'payment-service')
        .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
        .set('X-Internal-Event-Id', eventId).set('X-Internal-Timestamp', timestamp)
        .set('X-Internal-Signature', sig).set('X-Request-Id', id);
      if (proof) req.set('X-Internal-Request-Id-Proof', proof);
      return req.send(body);
    };
    const proof = signRequestCorrelation(secret, signature, id);
    expect((await call(signature, proof)).status).toBe(400);
    expect((await call(signature, '0'.repeat(64))).status).toBe(400);
    expect((await call(signature)).status).toBe(400);
    expect((await call('0'.repeat(64), proof)).status).toBe(401);
    const logs = c.records().filter(r => r.event === 'http_request');
    expect(logs).toHaveLength(4); expect(logs[0].parentReqId).toBe(id);
    for (const log of logs.slice(1)) expect(log.parentReqId).toBeUndefined();
    for (const value of [proof, signature, secret, apiKey, bookingId]) expect(c.lines.join('')).not.toContain(value);
  });
});
