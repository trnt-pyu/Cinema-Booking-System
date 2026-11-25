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
