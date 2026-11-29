import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('internal Payment Service confirmation endpoint', () => {
  let app;

  beforeEach(() => {
    app = createApp();
    app.locals.internalApiKey = 'test-internal-api-key';
  });

  it('rejects requests without the internal API key', async () => {
    const response = await request(app)
      .patch('/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result')
      .send({});

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED_INTERNAL_REQUEST');
  });

  it('validates callback input before accessing the database', async () => {
    const response = await request(app)
      .patch('/internal/v1/bookings/44444444-4444-4444-8444-444444444444/payment-result')
      .set('X-Internal-Api-Key', 'test-internal-api-key')
      .send({ status: 'succeeded' });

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
