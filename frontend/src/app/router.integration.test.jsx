// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppProviders } from './AppProviders.jsx';
import { routes } from './router.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(path) {
  return render(<AppProviders queryClient={new QueryClient()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></AppProviders>);
}
it('keeps a verified ticket and QR data between lazy routes and discards it on reload', async () => {
  const qrDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    json: async () => ({
      data: url.endsWith('/request')
        ? { lookupId: 'lookup', message: 'Đã gửi mã' }
        : {
            booking: { referenceCode: 'ABC123' },
            tickets: [
              {
                ticketId: 'ticket-01',
                movieTitle: 'Mai',
                cinemaName: 'CGV Vincom Đồng Khởi',
                roomName: 'Phòng 01',
                startsAt: '2026-11-25T12:00:00.000Z',
                seatLabel: 'A4',
                status: 'valid',
                qrDataUrl,
              },
            ],
            emailSent: true,
          },
    }),
  })));
  const user = userEvent.setup();
  const first = setup('/tickets');
  await user.type(await screen.findByLabelText('Mã đặt vé'), 'ABC123');
  await user.type(screen.getByLabelText('Email nhận vé'), 'test@example.test');
  await user.click(screen.getByRole('button', { name: 'Gửi mã xác minh' }));
  await user.type(await screen.findByLabelText('Mã xác minh gồm 6 chữ số'), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác minh và xem vé' }));
  expect(await screen.findByRole('heading', { name: 'Vé điện tử' })).toBeTruthy();
  expect(screen.getByText('ABC123')).toBeTruthy();
  expect(screen.getByText('Mai')).toBeTruthy();
  expect(screen.getByText(/Ghế:\s*A4/)).toBeTruthy();
  const qrImg = screen.getByAltText('Mã QR cho ghế A4');
  expect(qrImg.getAttribute('src')).toBe(qrDataUrl);
  first.unmount();
  setup('/tickets/detail');
  expect(await screen.findByRole('heading', { name: 'Tra cứu vé điện tử' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Vé điện tử' })).toBeNull();
  expect(screen.queryByAltText('Mã QR cho ghế A4')).toBeNull();
});

it('opens the real seat snapshot for the showtime selected on the movie page', async () => {
  const movieId = '11111111-1111-4111-8111-111111111111';
  const showtimeId = '22222222-2222-4222-8222-222222222222';
  const fetchMock = vi.fn(async (url) => {
    const path = String(url);
    if (path.includes(`/showtimes/${showtimeId}/seats`)) {
      return { ok: true, json: async () => ({ data: [
        { seatId: 'seat-a1', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', amountVnd: 85000, couplePairId: null },
      ] }) };
    }
    if (path.includes('/showtimes?')) {
      return { ok: true, json: async () => ({ data: [{
        id: showtimeId, cinemaId: 'cinema', cinemaName: 'Rạp thử', roomName: 'Phòng 1',
        startsAt: '2027-01-01T10:00:00Z', endsAt: '2027-01-01T12:00:00Z', prices: [],
      }] }) };
    }
    if (path.includes(`/movies/${movieId}`)) {
      return { ok: true, json: async () => ({ data: { id: movieId, title: 'Phim thử', status: 'now_showing' } }) };
    }
    return { ok: true, json: async () => ({ data: [] }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  setup(`/movies/${movieId}`);

  await user.click(await screen.findByTestId(`showtime-slot-${showtimeId}`));
  expect(await screen.findByRole('button', { name: /Ghế thường A1, Còn trống/ })).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/v1/showtimes/${showtimeId}/seats`,
    expect.objectContaining({ cache: 'no-store' }),
  );
  expect(screen.getByText(/chưa giữ ghế hoặc tạo đơn đặt vé/)).toBeTruthy();
});
