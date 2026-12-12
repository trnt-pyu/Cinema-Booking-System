import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelCustomerBooking, cancelGuestBooking } from './booking.api.js';

afterEach(() => vi.unstubAllGlobals());

describe('booking cancellation API', () => {
  it('cancels a Customer with bearer authentication and an empty body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({ data: { cancellationStatus: 'refund_pending' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await cancelCustomerBooking('11111111-1111-4111-8111-111111111111', 'access-token');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      body: '{}',
    });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer access-token');
  });

  it('does not report success for a pending refund response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({ data: { cancellationStatus: 'refund_pending' } }),
    }));
    const result = await cancelGuestBooking(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '123456',
    );
    expect(result.status).toBe(202);
    expect(result.data.cancellationStatus).toBe('refund_pending');
  });
});
