import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';

describe('internal Payment Service confirmation endpoint', () => {
  let app;
  const signingSecret = 'test-only-internal-signing-secret-at-least-32-bytes';
  const internalApiKey = 'test-internal-api-key-at-least-32-bytes';

  beforeEach(() => {
    app = createApp();
    app.locals.internalApiKey = internalApiKey;
    app.locals.internalHmacSecret = signingSecret;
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
