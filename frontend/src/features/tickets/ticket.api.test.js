import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestTicketLookup, verifyTicketLookup } from './ticket.api.js';
import { cancelGuestBooking } from '../booking/booking.api.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('D-06 Ticket Lookup API client', () => {
  it('sends booking reference/email without leaking credentials in the URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { lookupId: 'fake-id', message: 'Đã nhận yêu cầu' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const value = await requestTicketLookup({ referenceCode: 'BK-ABC', email: 'guest@example.test' });
    expect(value.lookupId).toBe('fake-id');
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/tickets/lookup/request');
    expect(options.method).toBe('POST');
    expect(options.cache).toBe('no-store');
    expect(JSON.parse(options.body)).toEqual({ referenceCode: 'BK-ABC', email: 'guest@example.test' });
    expect(url).not.toContain('guest@');
  });

  it('sends one-time code via POST and shows mapped validation errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { code: 'INVALID_OR_EXPIRED_CODE' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(verifyTicketLookup({ lookupId: 'fake-id', code: '000000' }))
      .rejects.toThrow('Mã xác minh không đúng hoặc đã hết hạn');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/tickets/lookup/verify');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  });

  it('returns QR credentials only from an authorized API response', async () => {
    const tickets = [{ ticketId: 'ticket-1', seatLabel: 'A1', qrDataUrl: 'data:image/png;base64,abcd', manualCode: 'ctm_v1_' + 'a'.repeat(32) }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { tickets } }) }));
    const data = await verifyTicketLookup({ lookupId: 'fake-id', code: '123456' });
    expect(data.tickets).toEqual(tickets);
  });

  it('sends Guest cancellation OTP only in the request body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({
        data: {
          bookingId: '11111111-1111-4111-8111-111111111111',
          cancellationStatus: 'refund_pending',
        },
      }),
    }));
    const result = await cancelGuestBooking(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '123456',
    );
    expect(result.status).toBe(202);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/v1/bookings/11111111-1111-4111-8111-111111111111/cancel');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({
      lookupId: '22222222-2222-4222-8222-222222222222',
      code: '123456',
    });
    expect(url).not.toContain('123456');
  });

  it('shows a specific message when cancellation is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 'CANCELLATION_UNAVAILABLE' } }),
    }));
    await expect(cancelGuestBooking('booking-id', 'lookup-id', '123456'))
      .rejects.toMatchObject({
        message: 'Dịch vụ hủy vé tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
        code: 'CANCELLATION_UNAVAILABLE',
        status: 503,
      });
  });
});
