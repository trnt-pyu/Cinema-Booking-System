import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { assertHttpResponse } from '../scripts/d13-openapi-check.mjs';
import { createApp } from '../src/app.js';
import { BookingError } from '../src/modules/booking/booking.service.js';
import { createCancellationRouter } from '../src/modules/booking/booking.routes.js';
import { bearer, fixtureUsers, TEST_JWT_SECRET } from './helpers/auth-token.js';
import { createAuthDatabase } from './helpers/auth-database.js';

const bookingId = '11111111-1111-4111-8111-111111111111';
const customerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('C-10 cancellation route', () => {
  let app;
  let processor;

  beforeEach(() => {
    fixtureUsers.set(customerId, { role: 'customer', cinemaId: null });
    processor = vi.fn(async () => ({
      httpStatus: 202,
      data: { bookingId, cancellationStatus: 'refund_pending' },
    }));
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.set('cancellationProcessor', processor);
    app.set('paymentRefundClient', { refund: vi.fn() });
  });

  it('requires JWT for a Customer and forwards the authenticated owner', async () => {
    const response = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',202,response);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(processor).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Object),
      expect.objectContaining({
        bookingId,
        actor: { type: 'customer', userId: customerId },
        guestAccess: {},
      }),
    );
  });

  it('maps completed cancellation through the actual HTTP controller', async () => {
    processor.mockResolvedValueOnce({httpStatus:200,data:{bookingId,status:'cancelled',
      paymentStatus:'refunded',refundedAt:'2030-01-01T00:00:00.000Z'}});
    const response=await request(app).post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization',bearer({userId:customerId,role:'customer'})).send({});
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',200,response);
    expect(response.body.data).toEqual({bookingId,status:'cancelled',paymentStatus:'refunded',
      refundedAt:'2030-01-01T00:00:00.000Z'});
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('requires a complete Guest OTP and does not trust a booking code', async () => {
    const invalid = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({ referenceCode: 'BK-1234', email: 'guest@example.test' });
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',400,invalid);
    expect(processor).not.toHaveBeenCalled();

    const guest = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({
        lookupId: '22222222-2222-4222-8222-222222222222',
        code: '123456',
      });
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',202,guest);
    expect(processor.mock.calls[0][2].actor).toEqual({ type: 'guest' });
  });

  it('maps ownership and terminal refund errors', async () => {
    processor.mockRejectedValueOnce(
      new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.'),
    );
    const forbidden = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({
        lookupId: '22222222-2222-4222-8222-222222222222',
        code: '123456',
      });
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',404,forbidden);
    expect(forbidden.body.error.code).toBe('BOOKING_NOT_FOUND');

    processor.mockRejectedValueOnce(
      new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.'),
    );
    const failed = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    assertHttpResponse('/api/v1/bookings/{id}/cancel','post',422,failed);
    expect(failed.body.error.code).toBe('REFUND_FAILED');
  });

  it('does not downgrade invalid Authorization to Guest', async () => {
    const response = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', '')
      .send({
        lookupId: '22222222-2222-4222-8222-222222222222',
        code: '123456',
      });
    expect(response.status).toBe(401);
    expect(processor).not.toHaveBeenCalled();
  });

  it('limits cancellation requests even when the router is mounted independently', async () => {
    const isolatedApp = express();
    isolatedApp.use(createCancellationRouter({ limit: 1, windowMs: 60000 }));

    const first = await request(isolatedApp).post(`/bookings/${bookingId}/cancel`).set('Authorization', '');
    const second = await request(isolatedApp).post(`/bookings/${bookingId}/cancel`).set('Authorization', '');

    expect(first.status).toBe(401);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(second.headers['cache-control']).toBe('no-store');
    expect(second.headers['retry-after']).toBeDefined();
  });

  it('limits malformed cancellation requests before JSON parsing', async () => {
    const limited = createApp({ securityOptions: { cancellation: { limit: 1, windowMs: 60000 } } });
    const first = await request(limited).post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Content-Type', 'application/json').send('{');
    const second = await request(limited).post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Content-Type', 'application/json').send('{');
    expect(first.status).toBe(400);
    expect(second.status).toBe(429);
    expect(second.headers['cache-control']).toBe('no-store');
  });

  it('returns cancellation unavailable for invalid notifier configuration', async () => {
    vi.stubEnv('NOTIFICATION_SERVICE_URL', 'http://invalid.example.test');
    try {
      const response = await request(app)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
        .send({});
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('CANCELLATION_UNAVAILABLE');
      expect(processor).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
