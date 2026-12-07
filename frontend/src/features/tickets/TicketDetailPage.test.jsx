// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TicketSessionProvider } from './TicketSession.jsx';
import { TicketDetailPage } from './TicketDetailPage.jsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps a 202 Guest cancellation pending instead of showing refund success', async () => {
  const startsAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
  const initialData = {
    booking: {
      bookingId: '11111111-1111-4111-8111-111111111111',
      referenceCode: 'BK-CANCEL',
    },
    cancellation: {
      referenceCode: 'BK-CANCEL',
      email: 'guest@example.test',
    },
    tickets: [{
      ticketId: 'ticket-1',
      movieTitle: 'Cancellation film',
      cinemaName: 'Cinema A',
      roomName: 'Room 1',
      startsAt,
      seatLabel: 'A1',
      status: 'valid',
      qrDataUrl: 'data:image/png;base64,test',
      manualCode: 'ctm_v1_' + 'a'.repeat(32),
    }],
    emailSent: true,
  };
  vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({
      ok: true,
      status: 202,
      json: async () => ({
        data: {
          lookupId: '22222222-2222-4222-8222-222222222222',
          message: 'Đã gửi mã',
        },
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 202,
      json: async () => ({
        data: {
          bookingId: initialData.booking.bookingId,
          cancellationStatus: 'refund_pending',
        },
      }),
    }));
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/tickets/detail']}>
      <TicketSessionProvider initialData={initialData}>
        <TicketDetailPage />
      </TicketSessionProvider>
    </MemoryRouter>,
  );

  await user.click(screen.getByRole('button', { name: 'Hủy booking và hoàn 100%' }));
  await user.type(await screen.findByLabelText('Mã xác minh hủy gồm 6 chữ số'), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác nhận hủy và hoàn tiền' }));

  expect(await screen.findByText(/Đang chờ hoàn tiền được xác nhận/)).toBeTruthy();
  expect(screen.queryByText(/hủy vé và xác nhận hoàn tiền thành công/i)).toBeNull();
  expect(screen.getByAltText('Mã QR cho ghế A1')).toBeTruthy();
});

it('allows requesting a new OTP after request failure or expiry while a refund is pending', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const initialData = {
    booking: { bookingId: '11111111-1111-4111-8111-111111111111', referenceCode: 'BK-CANCEL' },
    cancellation: { referenceCode: 'BK-CANCEL', email: 'guest@example.test' },
    tickets: [{
      ticketId: 'ticket-1', movieTitle: 'Film', cinemaName: 'Cinema', roomName: 'Room',
      startsAt: new Date(now + 4 * 60 * 60 * 1000).toISOString(),
      seatLabel: 'A1', status: 'valid', qrDataUrl: 'data:image/png;base64,test',
    }],
    emailSent: true,
  };
  const response = (ok, status, payload) => ({ ok, status, json: async () => payload });
  const fetch = vi.fn()
    .mockResolvedValueOnce(response(false, 503, { error: { code: 'LOOKUP_UNAVAILABLE' } }))
    .mockResolvedValueOnce(response(true, 202, { data: { lookupId: 'first' } }))
    .mockResolvedValueOnce(response(true, 202, { data: { cancellationStatus: 'refund_pending' } }))
    .mockResolvedValueOnce(response(false, 400, { error: { code: 'INVALID_OR_EXPIRED_CODE' } }))
    .mockResolvedValueOnce(response(true, 202, { data: { lookupId: 'second' } }))
    .mockResolvedValueOnce(response(true, 200, { data: { status: 'cancelled' } }));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('confirm', vi.fn(() => true));
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/tickets/detail']}>
      <TicketSessionProvider initialData={initialData}>
        <TicketDetailPage />
      </TicketSessionProvider>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: 'Hủy booking và hoàn 100%' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Dịch vụ gửi mã xác minh chưa sẵn sàng.');
  await user.click(screen.getByRole('button', { name: 'Gửi lại mã xác minh' }));
  await user.type(await screen.findByLabelText('Mã xác minh hủy gồm 6 chữ số'), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác nhận hủy và hoàn tiền' }));
  expect(await screen.findByText(/Đang chờ hoàn tiền/)).toBeTruthy();
  clock.mockReturnValue(now + 3 * 60 * 60 * 1000);
  await user.type(screen.getByLabelText('Mã xác minh hủy gồm 6 chữ số'), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác nhận hủy và hoàn tiền' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Mã xác minh không đúng hoặc đã hết hạn.');
  await user.click(screen.getByRole('button', { name: 'Gửi lại mã xác minh' }));
  await user.type(screen.getByLabelText('Mã xác minh hủy gồm 6 chữ số'), '654321');
  await user.click(screen.getByRole('button', { name: 'Xác nhận hủy và hoàn tiền' }));
  expect(await screen.findByText(/Đã hủy vé và xác nhận hoàn tiền thành công/)).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[5][1].body)).toEqual({ lookupId: 'second', code: '654321' });
  expect(screen.queryByAltText('Mã QR cho ghế A1')).toBeNull();
});

it('keeps recovery available when a cancellation response is lost near the cutoff', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, status: 202, json: async () => ({ data: { lookupId: 'first' } }) })
    .mockRejectedValueOnce(new Error('Network unavailable'))
    .mockResolvedValueOnce({ ok: true, status: 202, json: async () => ({ data: { lookupId: 'second' } }) }));
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/tickets/detail']}>
      <TicketSessionProvider initialData={{
        booking: { bookingId: 'booking', referenceCode: 'BK-CANCEL' },
        cancellation: { referenceCode: 'BK-CANCEL', email: 'guest@example.test' },
        tickets: [{
          ticketId: 'ticket', movieTitle: 'Film', cinemaName: 'Cinema', roomName: 'Room',
          startsAt: new Date(now + 4 * 60 * 60 * 1000).toISOString(),
          seatLabel: 'A1', status: 'valid',
        }],
        emailSent: true,
      }}>
        <TicketDetailPage />
      </TicketSessionProvider>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: 'Hủy booking và hoàn 100%' }));
  await user.type(await screen.findByLabelText('Mã xác minh hủy gồm 6 chữ số'), '123456');
  clock.mockReturnValue(now + 3 * 60 * 60 * 1000);
  await user.click(screen.getByRole('button', { name: 'Xác nhận hủy và hoàn tiền' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Network unavailable');
  await user.click(screen.getByRole('button', { name: 'Gửi lại mã xác minh' }));
  expect(screen.getByLabelText('Mã xác minh hủy gồm 6 chữ số').value).toBe('');
});
