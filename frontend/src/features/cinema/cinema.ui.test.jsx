// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/AuthProvider.jsx';
import { AuthForm } from '../auth/AuthPages.jsx';
import { adminCinemaKeys, publicCinemaKeys } from './cinema.keys.js';
import { AdminCinemasPage, AdminRoomsPage } from './AdminCinemaPages.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><AuthProvider><MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<AuthForm mode="login" />} />
    <Route path="/profile" element={path === 'cinemas' ? <AdminCinemasPage /> : <AdminRoomsPage />} />
  </Routes></MemoryRouter></AuthProvider></QueryClientProvider>);
  return { ...view, client };
}
const json = (data) => ({ ok: true, json: async () => ({ data }) });
async function signIn() {
  await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
  await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}
describe('cinema administration', () => {
  it('creates a cinema through the API with the logged in bearer token', async () => {
    const fetch = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
      if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
      if (options.method === 'POST') return json({ id: 'c1', name: 'Rạp mới', address: 'Hà Nội' });
      return { ok: true, json: async () => ({ data: [], pagination: { totalPages: 1 } }) };
    });
    vi.stubGlobal('fetch', fetch);
    const { client } = setup('cinemas');
    const publicKey = publicCinemaKeys.list({ page: 2, limit: 10, q: 'Hà Nội' });
    client.setQueryData(publicKey, { data: [] });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await signIn();
    await userEvent.type(await screen.findByLabelText('Tên'), 'Rạp mới');
    await userEvent.type(screen.getByLabelText('Địa chỉ'), 'Hà Nội');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/cinemas', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer access' }), body: JSON.stringify({ name: 'Rạp mới', address: 'Hà Nội' }) })));
    await waitFor(() => expect(client.getQueryState(publicKey).isInvalidated).toBe(true));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: publicCinemaKeys.lists });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminCinemaKeys.all });
  });
  it('renders stored cinema markup as text, not HTML', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
      if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
      return { ok: true, json: async () => ({ data: [{ id: 'c1', name: payload, address: '<script>alert(1)</script>' }], pagination: { totalPages: 1 } }) };
    }));
    const { container } = setup('cinemas'); await signIn();
    expect(await screen.findByText(payload)).toBeTruthy();
    expect(screen.getByText('<script>alert(1)</script>', { exact: false })).toBeTruthy();
    expect(container.querySelector('img, script')).toBeNull();
  });
  it('confirms cinema deletion through the shared dialog', async () => {
    const fetch = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
      if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
      if (options.method === 'DELETE') return json({});
      return { ok: true, json: async () => ({ data: [{ id: 'c1', name: 'Cinema', address: 'Hà Nội' }], pagination: { totalPages: 1 } }) };
    });
    vi.stubGlobal('fetch', fetch); setup('cinemas'); await signIn();
    const trigger = await screen.findByRole('button', { name: 'Xóa' });
    await userEvent.click(trigger);
    expect(screen.getByRole('dialog').textContent).toContain('Cinema');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(fetch.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    await userEvent.click(trigger);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/cinemas/c1', expect.objectContaining({ method: 'DELETE' })));
  });
  it('creates a reciprocal couple pair in the seat layout', async () => {
    const fetch = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
      if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
      if (url.includes('/cinemas?page=')) return { ok: true, json: async () => ({ data: [{ id: 'c1', name: 'Cinema' }], pagination: { totalPages: 1 } }) };
      if (url.endsWith('/cinemas/c1/rooms')) return json([{ id: 'r1', name: 'Phòng 1' }]);
      if (url.endsWith('/rooms/r1/seats') && options.method === 'PUT') return json([]);
      if (url.endsWith('/rooms/r1/seats')) return json([]);
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal('fetch', fetch); setup('rooms'); await signIn();
    await userEvent.selectOptions(await screen.findByLabelText('Cụm rạp'), 'c1');
    await userEvent.click(await screen.findByRole('button', { name: 'Cấu hình ghế' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Thêm cặp ghế đôi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lưu sơ đồ' }));
    await waitFor(() => expect(fetch.mock.calls.some(([url, opts]) => url.endsWith('/rooms/r1/seats') && opts?.method === 'PUT')).toBe(true));
    const call = fetch.mock.calls.find(([url, opts]) => url.endsWith('/rooms/r1/seats') && opts?.method === 'PUT');
    expect(await screen.findByText('Đã lưu sơ đồ ghế.')).toBeTruthy();
    const [a, b] = JSON.parse(call[1].body).seats;
    expect(a.seatType).toBe('couple'); expect(b.seatType).toBe('couple');
    expect(a.couplePairId).toBe(b.id); expect(b.couplePairId).toBe(a.id);
  });
});

it('shows backend validation details alongside the matching cinema field', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
    if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
    if (options.method === 'POST') return {
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu gửi lên không hợp lệ.',
          details: [{ field: 'address', message: 'Địa chỉ không hợp lệ.' }],
        },
      }),
    };
    return { ok: true, json: async () => ({ data: [], pagination: { totalPages: 1 } }) };
  }));
  setup('cinemas');
  await signIn();
  await userEvent.type(await screen.findByLabelText('Tên'), 'Rạp mới');
  await userEvent.type(screen.getByLabelText('Địa chỉ'), 'Hà Nội');
  await userEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  const error = await screen.findByText('Địa chỉ không hợp lệ.');
  expect(screen.getByLabelText('Địa chỉ').getAttribute('aria-describedby')).toBe(error.id);
  expect(screen.getByLabelText('Tên').hasAttribute('aria-invalid')).toBe(false);
});

it.each([
  { action: 'xóa phòng', method: 'DELETE', endpoint: '/rooms/r1', triggerName: 'Xóa', confirmName: 'Xóa' },
  { action: 'thay sơ đồ', method: 'PUT', endpoint: '/rooms/r1/seats', triggerName: 'Lưu sơ đồ', confirmName: 'Thay sơ đồ' },
])('requires confirmation to $action and restores focus on cancel', async ({ method, endpoint, triggerName, confirmName }) => {
  const fetch = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/auth/login')) return json({ accessToken: 'access', userId: '1', expiresIn: 900 });
    if (url.endsWith('/users/me')) return json({ id: 'admin', email: 'admin@example.com', role: 'admin' });
    if (url.includes('/cinemas?page=')) return { ok: true, json: async () => ({ data: [{ id: 'c1', name: 'Rạp 1' }], pagination: { totalPages: 1 } }) };
    if (url.endsWith('/cinemas/c1/rooms')) return json([{ id: 'r1', name: 'Phòng 1' }]);
    if (options.method === method) return json({});
    if (url.endsWith('/rooms/r1/seats')) return json([{ id: 's1', rowLabel: 'A', seatNumber: 1, seatType: 'standard' }]);
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  setup('rooms');
  await signIn();
  await userEvent.selectOptions(await screen.findByLabelText('Cụm rạp'), 'c1');
  if (method === 'PUT') await userEvent.click(await screen.findByRole('button', { name: 'Cấu hình ghế' }));
  const trigger = await screen.findByRole('button', { name: triggerName });
  await userEvent.click(trigger);
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('Phòng 1');
  expect(dialog.textContent).toContain('không thể hoàn tác');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(fetch.mock.calls.some(([, options]) => options?.method === method)).toBe(false);
  await userEvent.click(trigger);
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmName }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api/v1${endpoint}`, expect.objectContaining({ method })));
  if (method === 'PUT') await waitFor(() => expect(document.activeElement).toBe(trigger));
});
