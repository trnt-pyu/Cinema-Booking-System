// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const resendRows = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'staff@example.test', role: 'staff', emailVerified: false, cinemaIds: [] },
  { id: '22222222-2222-4222-8222-222222222222', email: 'manager@example.test', role: 'manager', emailVerified: false, cinemaIds: [] },
  { id: '33333333-3333-4333-8333-333333333333', email: 'verified@example.test', role: 'admin', emailVerified: true, cinemaIds: [] },
  { id: '44444444-4444-4444-8444-444444444444', email: 'customer@example.test', role: 'customer', emailVerified: false, cinemaIds: [] },
  { id: '55555555-5555-4555-8555-555555555555', email: 'unknown@example.test', role: 'staff', cinemaIds: [] },
];

async function setupResend(response) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (options.method === 'POST') return typeof response === 'function' ? response() : response;
    return { ok: true, json: async () => ({ data: url.includes('/cinemas') ? [] : resendRows, pagination: { totalPages: 1 } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('staff@example.test');
  return fetchMock;
}

async function openResend() {
  await userEvent.click(screen.getByRole('button', { name: 'Gửi lại mã xác thực cho staff@example.test' }));
}

it('offers resend only for unverified non-customer accounts', async () => {
  await setupResend();
  expect(screen.getAllByRole('button', { name: /Gửi lại mã xác thực cho/ })).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Gửi lại mã xác thực cho manager@example.test' })).toBeTruthy();
});

it('confirms and reports the expiry without displaying a code', async () => {
  const expiresAt = '2026-12-13T10:30:00.000Z';
  const fetchMock = await setupResend({ ok: true, status: 202, json: async () => ({ data: { accepted: true, expiresAt, code: '123456' } }) });
  await openResend();
  await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
  const message = await screen.findByText(`Đã gửi lại mã, hết hạn lúc ${new Date(expiresAt).toLocaleString('vi-VN')}`);
  expect(message.getAttribute('aria-live')).toBe('polite');
  expect(document.body.textContent).not.toContain('123456');
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/admin/users/11111111-1111-4111-8111-111111111111/resend-verification', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }) }));
});

it.each([
  [429, '121', 'Đã gửi quá số lần cho phép, thử lại sau 3 phút'],
  [404, null, 'Tài khoản không cần gửi lại mã'],
  [503, null, 'Dịch vụ gửi thư chưa sẵn sàng, thử lại sau'],
  [400, null, 'Không thể gửi lại mã xác thực, thử lại sau'],
])('shows the correct message for HTTP %i', async (status, retryAfter, message) => {
  await setupResend({ ok: false, status, headers: new globalThis.Headers(retryAfter ? { 'Retry-After': retryAfter } : {}), json: async () => ({ error: { code: 'ERROR', message: 'error' } }) });
  await openResend();
  await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
  expect(await screen.findByText(message)).toBeTruthy();
});

it('sends only one request for a double confirmation while in flight', async () => {
  let resolveRequest;
  const fetchMock = await setupResend(() => new Promise((resolve) => { resolveRequest = resolve; }));
  await openResend();
  const confirm = screen.getByRole('button', { name: 'Xác nhận' });
  act(() => { fireEvent.click(confirm); fireEvent.click(confirm); });
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  await act(async () => resolveRequest({ ok: true, json: async () => ({ data: { accepted: true, expiresAt: '2026-12-13T10:30:00.000Z' } }) }));
});

it('does not send a request when confirmation is canceled', async () => {
  const fetchMock = await setupResend();
  await openResend();
  await userEvent.click(screen.getByRole('button', { name: 'Hủy' }));
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
});
