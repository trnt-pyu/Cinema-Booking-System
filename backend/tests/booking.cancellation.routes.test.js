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
});
