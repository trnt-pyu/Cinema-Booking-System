import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { testServiceIdentities } from './helpers/service-identities.js';
import { SERVICE_SCOPES as D12_SCOPES, SERVICE_TOKEN_HEADER as D12_HEADER } from '../src/security/service-token.js';
import { createApp } from '../src/app.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';

const d12Keys = testServiceIdentities();
describe('internal Payment Service confirmation endpoint', () => {
  let app;
  const signingSecret = 'test-only-internal-signing-secret-at-least-32-bytes';
  const internalApiKey = 'test-internal-api-key-at-least-32-bytes';

  beforeEach(() => {
    app = createApp();
    app.locals.internalApiKey = internalApiKey;
    app.locals.internalHmacSecret = signingSecret;
    app.locals.serviceIdentity = d12Keys.core;
  });

  it('rejects requests without the internal API key', async () => {
    const response = await request(app)
      .patch('/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result')
      .send({});

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('validates callback input before accessing the database', async () => {
    const body = JSON.stringify({ status: 'succeeded' });
    const eventId = '55555555-5555-4555-8555-555555555555';
    const path = '/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result';
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await request(app)
      .patch(path)
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Api-Key', internalApiKey)
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', eventId)
      .set('X-Internal-Timestamp', timestamp)
      .set('X-Internal-Signature', signInternalRequest({
        body, source: 'payment-service', eventId, timestamp, method: 'PATCH', path,
      }, signingSecret))
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an invalid signature before parsing malformed JSON', async () => {
    const response = await request(app)
      .patch('/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', '55555555-5555-4555-8555-555555555555')
      .set('X-Internal-Timestamp', Math.floor(Date.now() / 1000).toString())
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Signature', '0'.repeat(64))
      .set('Content-Type', 'application/json')
      .send('{"status":');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_SIGNATURE');
  });

  it('parses JSON only after verifying the exact signed body', async () => {
    const body = '{"status":';
    const eventId = '55555555-5555-4555-8555-555555555555';
    const path = '/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result';
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await request(app)
      .patch(path)
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Api-Key', internalApiKey)
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', eventId)
      .set('X-Internal-Timestamp', timestamp)
      .set('X-Internal-Signature', signInternalRequest({
        body, source: 'payment-service', eventId, timestamp, method: 'PATCH', path,
      }, signingSecret))
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('rejects unsupported callback encodings before signature verification', async () => {
    const response = await request(app)
      .patch('/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result')
      .set('X-Internal-Api-Key', internalApiKey)
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'gzip')
      .send('{}');

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_CONTENT_ENCODING');
  });

  it('validates signed payment access requests before database access', async () => {
    const eventId = '55555555-5555-4555-8555-555555555554';
    const bookingId = '44444444-4444-4444-8444-444444444444';
    const body = JSON.stringify({
      bookingId,
      operation: 'process',
      simulateOutcome: 'succeeded',
      actor: { type: 'guest', bookingId },
    });
    const path = `/internal/v1/bookings/${bookingId}/payment-access`;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await request(app)
      .post(path)
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentAccess))
      .set('X-Internal-Api-Key', internalApiKey)
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', eventId)
      .set('X-Internal-Timestamp', timestamp)
      .set('X-Internal-Signature', signInternalRequest({
        body, source: 'payment-service', eventId, timestamp, method: 'POST', path,
      }, signingSecret))
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('does not expose payment processing from Core Service', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .send({ bookingId: '44444444-4444-4444-8444-444444444444' });

    // Unknown Core endpoints use the shared RESOURCE_NOT_FOUND contract.
    // Payment processing is exposed only by the separate Payment Service.
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });
});
