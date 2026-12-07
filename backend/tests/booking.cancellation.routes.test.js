import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { BookingError } from '../src/modules/booking/booking.service.js';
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
      notificationDue: false,
    }));
    app = createApp({ database: createAuthDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.set('cancellationProcessor', processor);
    app.set('paymentRefundClient', { refund: vi.fn() });
  });

  it('requires JWT for Customer and passes the live authenticated owner', async () => {
    const response = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    expect(response.status).toBe(202);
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

  it('requires a complete Guest OTP body and never authenticates by booking code', async () => {
    const missing = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({ referenceCode: 'BK-1234', email: 'guest@example.test' });
    expect(missing.status).toBe(400);
    expect(processor).not.toHaveBeenCalled();

    const guest = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({
        lookupId: '22222222-2222-4222-8222-222222222222',
        code: '123456',
      });
    expect(guest.status).toBe(202);
    expect(processor).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Object),
      expect.objectContaining({
        actor: { type: 'guest' },
        guestAccess: {
          lookupId: '22222222-2222-4222-8222-222222222222',
          code: '123456',
        },
      }),
    );
  });

  it('maps ownership and terminal refund contract errors without logging success', async () => {
    processor.mockRejectedValueOnce(
      new BookingError(403, 'INVALID_BOOKING_ACCESS', 'Không có quyền hủy booking này.'),
    );
    const forbidden = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({
        lookupId: '22222222-2222-4222-8222-222222222222',
        code: '123456',
      });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('INVALID_BOOKING_ACCESS');

    processor.mockRejectedValueOnce(
      new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.'),
    );
    const failed = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    expect(failed.status).toBe(422);
    expect(failed.body.error.code).toBe('REFUND_FAILED');
  });

  it('returns the cancellation unavailable contract for refund configuration errors', async () => {
    app.set('paymentRefundClient', null);
    const response = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('CANCELLATION_UNAVAILABLE');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(processor).not.toHaveBeenCalled();
  });

  it('does not downgrade an invalid Authorization header to Guest', async () => {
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

  it('limits cancellation requests per IP before authorization and processing', async () => {
    for (let i = 0; i < 20; i += 1) {
      const response = await request(app)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set('Authorization', 'invalid')
        .send({});
      expect(response.status).toBe(401);
    }

    const limited = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', bearer({ userId: customerId, role: 'customer' }))
      .send({});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['cache-control']).toBe('no-store');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    const guest = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .send({ lookupId: '22222222-2222-4222-8222-222222222222', code: '123456' });
    expect(guest.status).toBe(429);
    expect(processor).not.toHaveBeenCalled();

    const otherApp = createApp({ database: createAuthDatabase() });
    const fresh = await request(otherApp)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', 'invalid')
      .send({});
    expect(fresh.status).toBe(401);
  });

  it('uses the trusted proxy client IP for independent cancellation quotas', async () => {
    const proxiedApp = createApp({
      database: createAuthDatabase(),
      proxyEnv: { D09_PROXY_MODE: 'trusted', D09_TRUSTED_PROXY_IPS: '127.0.0.1' },
    });
    for (let i = 0; i < 20; i += 1) {
      const response = await request(proxiedApp)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set('X-Forwarded-For', '192.0.2.1')
        .set('Authorization', 'invalid');
      expect(response.status).toBe(401);
    }

    const limited = await request(proxiedApp)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('X-Forwarded-For', '192.0.2.1')
      .set('Authorization', 'invalid');
    const otherClient = await request(proxiedApp)
      .post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('X-Forwarded-For', '192.0.2.2')
      .set('Authorization', 'invalid');
    expect(limited.status).toBe(429);
    expect(otherClient.status).toBe(401);
  });
});
