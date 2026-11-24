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
it('keeps a verified ticket between lazy routes and discards it on reload', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => ({ data: url.endsWith('/request') ? { lookupId: 'lookup', message: 'Đã gửi mã' } : { booking: { referenceCode: 'ABC123' }, tickets: [], emailSent: true } }) })));
  const user = userEvent.setup();
  const first = setup('/tickets');
  await user.type(await screen.findByLabelText('Mã đặt vé'), 'ABC123');
  await user.type(screen.getByLabelText('Email nhận vé'), 'test@example.test');
  await user.click(screen.getByRole('button', { name: 'Gửi mã xác minh' }));
  await user.type(await screen.findByLabelText('Mã xác minh gồm 6 chữ số'), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác minh và xem vé' }));
  expect(await screen.findByRole('heading', { name: 'Vé điện tử' })).toBeTruthy();
  expect(screen.getByText('ABC123')).toBeTruthy();
  first.unmount();
  setup('/tickets/detail');
  expect(await screen.findByRole('heading', { name: 'Tra cứu vé điện tử' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Vé điện tử' })).toBeNull();
});
