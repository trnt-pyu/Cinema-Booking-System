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
      : { data: [], pagination: { totalPages: 1 } },
  })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/users'] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'Quản lý người dùng và phân quyền' })).toBeTruthy();
});

it('assigns a role and cinema through the authenticated admin API', async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === 'PUT') return { ok: true, json: async () => ({ data: {} }) };
    if (url.includes('/cinemas')) return { ok: true, json: async () => ({ data: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Rạp Một' }], pagination: { totalPages: 1 } }) };
    return { ok: true, json: async () => ({ data: [{ id: 'user-1', email: 'user@example.test', role: 'customer', cinemaIds: [] }], pagination: { totalPages: 1 } }) };
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('user@example.test');
  await userEvent.selectOptions(screen.getByLabelText('Vai trò'), 'manager');
  await userEvent.click(screen.getAllByLabelText('Rạp Một')[1]);
  await userEvent.click(screen.getByRole('button', { name: 'Lưu quyền' }));
  await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/admin/users/user-1', expect.objectContaining({
    method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }), body: JSON.stringify({ role: 'manager', cinemaIds: ['00000000-0000-4000-8000-000000000001'] }),
  })));
});

it('reflects newer role and assignments when the user list refreshes', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => url.includes('/cinemas')
    ? { data: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Rạp Một' }], pagination: { totalPages: 1 } }
    : { data: [{ id: 'user-1', email: 'user@example.test', role: 'customer', cinemaIds: [] }], pagination: { totalPages: 1 } } })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('user@example.test');
  act(() => client.setQueryData(['admin-users', 1], { data: [{ id: 'user-1', email: 'user@example.test', role: 'manager', cinemaIds: ['00000000-0000-4000-8000-000000000001'] }], pagination: { totalPages: 1 } }));
  await waitFor(() => expect(screen.getByLabelText('Vai trò').value).toBe('manager'));
  expect(screen.getAllByLabelText('Rạp Một')[1].checked).toBe(true);
});

it('creates a staff account with cinema assignments', async () => {
  const fetchMock = vi.fn(async (url, options) => {
    if (options.method === 'POST') return { ok: true, json: async () => ({ data: { userId: 'new-staff' } }) };
    if (url.includes('/cinemas')) return { ok: true, json: async () => ({ data: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Rạp Một' }], pagination: { totalPages: 1 } }) };
    return { ok: true, json: async () => ({ data: [], pagination: { totalPages: 0 } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('Tạo tài khoản Staff');
  await userEvent.type(screen.getByLabelText('Email'), 'staff@example.test');
  await userEvent.type(screen.getByLabelText('Mật khẩu ban đầu'), 'Password1');
  await userEvent.click(screen.getByLabelText('Rạp Một'));
  await userEvent.click(screen.getByRole('button', { name: 'Tạo Staff' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/admin/users', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ email: 'staff@example.test', password: 'Password1', cinemaIds: ['00000000-0000-4000-8000-000000000001'] }),
  })));
  expect((await screen.findByRole('status')).textContent).toContain('Đã tạo Staff');
});

it('sends the parsed (normalized) staff email, not the raw input (#158)', async () => {
  const fetchMock = vi.fn(async (url, options) => {
    if (options.method === 'POST') return { ok: true, json: async () => ({ data: { userId: 'new-staff' } }) };
    if (url.includes('/cinemas')) return { ok: true, json: async () => ({ data: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Rạp Một' }], pagination: { totalPages: 1 } }) };
    return { ok: true, json: async () => ({ data: [], pagination: { totalPages: 0 } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('Tạo tài khoản Staff');
  await userEvent.type(screen.getByLabelText('Email'), 'Staff@Example.TEST');
  await userEvent.type(screen.getByLabelText('Mật khẩu ban đầu'), 'Password1');
  await userEvent.click(screen.getByLabelText('Rạp Một'));
  await userEvent.click(screen.getByRole('button', { name: 'Tạo Staff' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/admin/users', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ email: 'staff@example.test', password: 'Password1', cinemaIds: ['00000000-0000-4000-8000-000000000001'] }),
  })));
  expect((await screen.findByRole('status')).textContent).toContain('Đã tạo Staff');
});
