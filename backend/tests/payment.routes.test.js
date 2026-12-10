import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createPaymentApp, trustedPaymentOrigin } from '../src/payment-app.js';
import { createPaymentCancellationRouter } from '../src/modules/payment/payment.cancellation.routes.js';
import { authTestDatabase, bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';
import { createGuestCheckoutToken } from '../src/modules/payment/guest-checkout-token.js';

const BOOKING_ID = '44444444-4444-4444-8444-444444444444';
const STAFF_ID = '66666666-6666-4666-8666-666666666666';

describe('Payment API authorization and validation', () => {
  let app;

  beforeEach(() => {
    app = createPaymentApp();
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.locals.paymentSimulatorEnabled = true;
    app.locals.db = (table) => {
      if (table === 'staff_assignments') {
        return {
          where: () => ({
            orderBy: () => ({
              select: async () => [],
            }),
          }),
        };
      }
      return {
        where: ({ id }) => ({
          first: async () => ({
            id,
            role: id === STAFF_ID ? 'staff' : 'customer',
            authorization_version: 0,
          }),
        }),
      };
    };
  });

  it('fails closed for an absent or insecure production frontend origin', () => {
    expect(() => trustedPaymentOrigin({
      NODE_ENV: 'production',
    })).toThrow('Invalid FRONTEND_ORIGIN');
    expect(() => trustedPaymentOrigin({
      NODE_ENV: 'production',
      FRONTEND_ORIGIN: 'http://cinema.example',
    })).toThrow('Production FRONTEND_ORIGIN requires HTTPS');
    expect(trustedPaymentOrigin({
      NODE_ENV: 'production',
      FRONTEND_ORIGIN: 'https://cinema.example',
    })).toBe('https://cinema.example');
  });

  it('rejects malformed and path-bearing frontend origins', () => {
    expect(() => trustedPaymentOrigin({
      NODE_ENV: 'development',
      FRONTEND_ORIGIN: 'not-a-url',
    })).toThrow('Invalid FRONTEND_ORIGIN');
    expect(() => trustedPaymentOrigin({
      NODE_ENV: 'development',
      FRONTEND_ORIGIN: 'http://localhost:5173/path',
    })).toThrow('Invalid FRONTEND_ORIGIN');
  });

  it('rejects a payment request without customer or guest credentials', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rate-limits repeated Payment Service calls per client', async () => {
    const limitedApp = createPaymentApp({
      securityOptions: {
        payment: { limit: 2, windowMs: 60000 },
      },
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await request(limitedApp)
        .post('/api/v1/payments/process')
        .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });
      expect(response.status).toBe(401);
    }
    const blocked = await request(limitedApp)
      .post('/api/v1/payments/process')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['cache-control']).toBe('no-store');
  });

  it('limits unauthenticated cancellation attempts across both routes before authorization', async () => {
    const isolated = express();
    isolated.locals.internalApiKey = 'payment-cancellation-test-key-at-least-32-bytes';
    isolated.use('/internal/v1', createPaymentCancellationRouter({ limit: 2, windowMs: 60000 }));
    for (const path of ['cancellation-reservations', 'cancellation-refunds']) {
      const response = await request(isolated).post(`/internal/v1/payments/${path}`);
      expect(response.status).toBe(401);
    }
    const blocked = await request(isolated).post('/internal/v1/payments/cancellation-reservations');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('fails closed when the Guest capability secret is too short', async () => {
    app.locals.bookingAccessTokenSecret = 'short-secret';
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('X-Guest-Checkout-Token', 'invalid')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('GUEST_CHECKOUT_NOT_CONFIGURED');
  });


  it('rejects an explicitly empty Authorization header instead of downgrading to Guest', async () => {
    const tokenSecret = 'payment-route-test-guest-checkout-secret-at-least-32-bytes';
    app.locals.bookingAccessTokenSecret = tokenSecret;
    const guestToken = createGuestCheckoutToken({
      bookingId: BOOKING_ID,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    }, tokenSecret);

    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', '')
      .set('X-Guest-Checkout-Token', guestToken)
      .set('Idempotency-Key', '55555555-5555-4555-8555-555555555557')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-customer access tokens', async () => {
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', bearer({ userId: STAFF_ID, role: 'staff' }))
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

  it('verifies Customer JWT statelessly before delegating live authorization to Core', async () => {
    app.locals.db = () => {
      throw new Error('Payment Service must not query the users table');
    };
    app.locals.coreClient = undefined;
    const response = await request(app)
      .post('/api/v1/payments/process')
      .set('Authorization', bearer({ role: 'customer' }))
      .set('Idempotency-Key', '55555555-5555-4555-8555-555555555558')
      .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('CORE_CONFIRMATION_UNAVAILABLE');
  });

  it('does not expose payment lookup to guests', async () => {
    const response = await request(app).get(`/api/v1/payments/${BOOKING_ID}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('disables the simulator by default in production', async () => {
    const previous = process.env.NODE_ENV;
    const previousFlag = process.env.PAYMENT_SIMULATOR_ENABLED;
    const previousOrigin = process.env.FRONTEND_ORIGIN;
    process.env.NODE_ENV = 'production';
    delete process.env.PAYMENT_SIMULATOR_ENABLED;
    process.env.FRONTEND_ORIGIN = 'https://cinema.example';
    try {
      const productionApp = createPaymentApp();
      productionApp.locals.jwtSecret = TEST_JWT_SECRET;
      productionApp.locals.db = authTestDatabase();
      const response = await request(productionApp)
        .post('/api/v1/payments/process')
        .set('Authorization', bearer({ role: 'customer' }))
        .set('Idempotency-Key', '55555555-5555-4555-8555-555555555556')
        .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('SIMULATOR_DISABLED');
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
      if (previousFlag === undefined) delete process.env.PAYMENT_SIMULATOR_ENABLED;
      else process.env.PAYMENT_SIMULATOR_ENABLED = previousFlag;
      if (previousOrigin === undefined) delete process.env.FRONTEND_ORIGIN;
      else process.env.FRONTEND_ORIGIN = previousOrigin;
    }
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

  it('keeps the simulator disabled by default in development', async () => {
    const previous = process.env.NODE_ENV;
    const previousFlag = process.env.PAYMENT_SIMULATOR_ENABLED;
    process.env.NODE_ENV = 'development';
    delete process.env.PAYMENT_SIMULATOR_ENABLED;
    try {
      const developmentApp = createPaymentApp({ database: {} });
      developmentApp.locals.jwtSecret = TEST_JWT_SECRET;
      const response = await request(developmentApp)
        .post('/api/v1/payments/process')
        .set('Authorization', bearer({ role: 'customer' }))
        .set('Idempotency-Key', '55555555-5555-4555-8555-555555555559')
        .send({ bookingId: BOOKING_ID, paymentMethod: 'simulator_card' });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('SIMULATOR_DISABLED');
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
      if (previousFlag === undefined) delete process.env.PAYMENT_SIMULATOR_ENABLED;
      else process.env.PAYMENT_SIMULATOR_ENABLED = previousFlag;
    }
  });
});
