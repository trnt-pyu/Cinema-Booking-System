// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../app/router.jsx';
import { AdminUsersPage } from './AdminUsersPage.jsx';

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ token: 'admin-token', user: { id: 'admin', role: 'admin' } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('loads user management through the protected admin route', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    json: async () => url.includes('/cinemas')
      ? { data: [], pagination: { totalPages: 1 } }
      : { data: [] },
  })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/users'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'Quản lý người dùng và phân quyền' })).toBeTruthy();
});

it('assigns a role and cinema through the authenticated admin API', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'PUT') return { ok: true, json: async () => ({ data: {} }) };
    if (url.includes('/cinemas')) return { ok: true, json: async () => ({ data: [{ id: 'cinema-1', name: 'Rạp Một' }], pagination: { totalPages: 1 } }) };
    return { ok: true, json: async () => ({ data: [{ id: 'user-1', email: 'user@example.test', role: 'customer', cinemaIds: [] }] }) };
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('user@example.test');
  await userEvent.selectOptions(screen.getByLabelText('Vai trò'), 'manager');
  await userEvent.click(screen.getByLabelText('Rạp Một'));
  await userEvent.click(screen.getByRole('button', { name: 'Lưu quyền' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/admin/users/user-1', expect.objectContaining({
    method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }), body: JSON.stringify({ role: 'manager', cinemaIds: ['cinema-1'] }),
  })));
});

it('reflects newer role and assignments when the user list refreshes', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => url.includes('/cinemas')
    ? { data: [{ id: 'cinema-1', name: 'Rạp Một' }], pagination: { totalPages: 1 } }
    : { data: [{ id: 'user-1', email: 'user@example.test', role: 'customer', cinemaIds: [] }] } })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('user@example.test');
  act(() => client.setQueryData(['admin-users', 1], [{ id: 'user-1', email: 'user@example.test', role: 'manager', cinemaIds: ['cinema-1'] }]));
  await waitFor(() => expect(screen.getByLabelText('Vai trò').value).toBe('manager'));
  expect(screen.getByLabelText('Rạp Một').checked).toBe(true);
});
