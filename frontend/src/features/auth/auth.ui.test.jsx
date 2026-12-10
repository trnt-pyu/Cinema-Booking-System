// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './AuthProvider.jsx';
import { AuthForm } from './AuthPages.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(path = '/login') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AuthProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<AuthForm key="login" mode="login" />} />
    <Route path="/register" element={<AuthForm key="register" mode="register" />} />
    <Route path="/verify-email" element={<AuthForm key="verify" mode="verify" />} />
    <Route path="/profile" element={<ProtectedRoute><p>Hồ sơ đã bảo vệ</p></ProtectedRoute>} />
    <Route path="/admin" element={<ProtectedRoute roles={['admin']}><p>Quản trị bí mật</p></ProtectedRoute>} />
  </Routes></MemoryRouter></AuthProvider></QueryClientProvider>);
}
describe('authentication UI', () => {
  it('redirects unauthenticated users away from admin', async () => {
    setup('/admin');
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeTruthy();
    expect(screen.queryByText('Quản trị bí mật')).toBeNull();
  });
  it('clears login password when navigating to registration', async () => {
    setup('/login');
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await userEvent.click(screen.getByRole('link', { name: 'Đăng ký' }));
    expect(screen.getByLabelText('Mật khẩu').value).toBe('');
  });
  it('validates registration without sending a request', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); setup('/register');
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(await screen.findByText('Email không hợp lệ')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('shows the sender error when registration gets 503 NOTIFICATION_UNAVAILABLE', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: { code: 'NOTIFICATION_UNAVAILABLE', message: 'x' } }) })));
    setup('/register');
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringMatching(/Không thể gửi email xác thực/));
  });
  it('shows one neutral notice after registration and never says the email is taken (#110)', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 202, json: async () => ({ data: { email: 'a@example.com', message: 'If the address can be used, an email with the next steps has been sent.' } }) }));
    vi.stubGlobal('fetch', fetch);
    setup('/register');
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringMatching(/email hướng dẫn tiếp theo/));
    expect(screen.getByRole('status').textContent).toContain('mật khẩu bạn vừa chọn');
    expect(screen.getByRole('link', { name: 'đăng nhập' }).getAttribute('href')).toBe('/login');
    expect(screen.queryByText(/đã được đăng ký/)).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('tells a customer to register again and staff to contact an admin when verification fails', () => {
    setup('/verify-email');
    expect(screen.getByRole('link', { name: 'đăng ký lại' }).getAttribute('href')).toBe('/register');
    expect(screen.getByText(/Staff, Manager, Admin liên hệ Admin/)).toBeTruthy();
  });
  it('requires a password for email verification and sends it with the code', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ data: { emailVerified: true } }) }));
    vi.stubGlobal('fetch', fetch);
    setup('/verify-email');
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Mã xác thực'), '123456');
    const password = screen.getByLabelText('Mật khẩu');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    await userEvent.click(screen.getByRole('button', { name: 'Xác thực email' }));
    expect(await screen.findByText('Mật khẩu cần ít nhất 8 ký tự')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.type(password, 'Password1');
    await userEvent.click(screen.getByRole('button', { name: 'Xác thực email' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeTruthy();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/verify-email', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ email: 'a@example.com', code: '123456', password: 'Password1' }),
    }));
  });
  it('revokes the new refresh session if loading the profile fails', async () => {
    const fetch = vi.fn(async (url) => {
      if (url.endsWith('/auth/login')) return { ok: true, json: async () => ({ data: { accessToken: 'access', userId: '1', expiresIn: 900 } }) };
      if (url.endsWith('/users/me')) return { ok: false, status: 503, json: async () => ({ error: { message: 'Không thể tải hồ sơ' } }) };
      return { ok: true, json: async () => ({ data: { loggedOut: true } }) };
    });
    vi.stubGlobal('fetch', fetch); setup('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'user@example.com');
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/logout', expect.objectContaining({ method: 'POST', credentials: 'include' }));
  });
  it('logs in using the API and rejects a customer from the admin page', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => ({ data: url.endsWith('/auth/login') ? { accessToken: 'access', userId: '1', expiresIn: 900 } : { id: '1', email: 'user@example.com', role: 'customer', emailVerified: true } }) })));
    setup('/admin');
    await userEvent.type(await screen.findByLabelText('Email'), 'user@example.com');
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('không có quyền'));
    expect(screen.queryByText('Quản trị bí mật')).toBeNull();
  });
});

it('shows backend validation details alongside the matching auth field', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        details: [{ field: 'password', message: 'Password must be at most 128 characters' }],
      },
    }),
  }));
  setup('/register');
  await userEvent.type(screen.getByLabelText('Email'), 'user@example.com');
  await userEvent.type(screen.getByLabelText('Mật khẩu'), 'Password1');
  await userEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
  const error = await screen.findByText('Mật khẩu không được dài quá 128 ký tự.');
  expect(screen.getByLabelText('Mật khẩu').getAttribute('aria-describedby')).toBe(error.id);
  expect(screen.getByLabelText('Email').hasAttribute('aria-invalid')).toBe(false);
});
