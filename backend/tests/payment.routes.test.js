import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createPaymentApp } from '../src/payment-app.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

const BOOKING_ID = '44444444-4444-4444-8444-444444444444';

describe('Payment API authorization and validation', () => {
  let app;

  beforeEach(() => {
    app = createPaymentApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.paymentSimulatorEnabled = true;
  });

  it('rejects a payment request without customer or guest credentials', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-customer access tokens', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', bearer({ role: 'admin' }))
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('requires an idempotency key before touching the database', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', bearer({ role: 'customer' }))
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('does not expose payment lookup to guests', async () => {
    const response = await request(app).get(`/api/v1/payments/${BOOKING_ID}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('disables the demo simulator when explicitly configured off', async () => {
    app.locals.paymentSimulatorEnabled = false;
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', bearer({ role: 'customer' }))
      .set('Idempotency-Key', '55555555-5555-4555-8555-555555555555')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SIMULATOR_DISABLED');
  });
});
