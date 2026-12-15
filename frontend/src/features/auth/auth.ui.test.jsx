// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './AuthProvider.jsx';
import { AuthForm, ForgotPasswordPage, ResetPasswordPage } from './AuthPages.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(path = '/login', resetPage = <ResetPasswordPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AuthProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<AuthForm key="login" mode="login" />} />
    <Route path="/register" element={<AuthForm key="register" mode="register" />} />
    <Route path="/verify-email" element={<AuthForm key="verify" mode="verify" />} />
    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    <Route path="/reset-password" element={resetPage} />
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
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Không thể gửi email. Vui lòng thử lại sau.');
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
  it('links the login page to the forgot-password page', async () => {
    setup('/login');
    await userEvent.click(screen.getByRole('link', { name: 'Quên mật khẩu?' }));
    expect(await screen.findByRole('heading', { name: 'Quên mật khẩu' })).toBeTruthy();
  });
  it('shows the same notice after a forgot-password request whatever the email (#109)', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 202, json: async () => ({ data: { message: 'If the address can be used, an email with the next steps has been sent.' } }) }));
    vi.stubGlobal('fetch', fetch);
    setup('/forgot-password');
    await userEvent.type(screen.getByLabelText('Email'), 'someone@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Gửi hướng dẫn' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringMatching(/Nếu email này dùng được/));
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/forgot-password', expect.objectContaining({ body: JSON.stringify({ email: 'someone@example.com' }) }));
  });
  it('shows the same email delivery error for different forgot-password addresses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false, status: 503, json: async () => ({ error: { code: 'NOTIFICATION_UNAVAILABLE' } }),
    })));
    setup('/forgot-password');
    for (const address of ['a@example.com', 'other@example.com']) {
      const field = screen.getByLabelText('Email');
      await userEvent.clear(field);
      await userEvent.type(field, address);
      await userEvent.click(screen.getByRole('button', { name: 'Gửi hướng dẫn' }));
      expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Không thể gửi email. Vui lòng thử lại sau.');
    }
  });
  it('resets the password with the token from the URL fragment, then clears it and returns to login', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: { passwordReset: true } }) }));
    vi.stubGlobal('fetch', fetch);
    const token = 'A'.repeat(43);
    setup(`/reset-password#token=${token}`);
    await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'NewPassw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Mật khẩu đã được đổi/);
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/reset-password', expect.objectContaining({ body: JSON.stringify({ token, password: 'NewPassw0rd' }) }));
  });
  it('does not send a reset when the passwords differ or are weak', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    setup(`/reset-password#token=${'A'.repeat(43)}`);
    await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'Different1Pass');
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText('Mật khẩu nhập lại không khớp')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('shows an actionable error for an expired link and keeps the token out of the page', async () => {
    const error = Object.assign(new Error('Invalid or expired reset link'), { code: 'INVALID_RESET_TOKEN', status: 400 });
    const fetch = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { code: error.code, message: error.message } }) }));
    vi.stubGlobal('fetch', fetch);
    const token = 'B'.repeat(43);
    const { container } = setup(`/reset-password#token=${token}`);
    await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'NewPassw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringMatching(/yêu cầu liên kết mới/));
    expect(container.innerHTML).not.toContain(token);
  });
  it('asks for a new link when the reset page has no token', async () => {
    setup('/reset-password');
    expect(screen.getByRole('alert').textContent).toMatch(/không hợp lệ/);
    expect(screen.getByRole('link', { name: 'Yêu cầu liên kết mới' }).getAttribute('href')).toBe('/forgot-password');
  });
  it.each(['A'.repeat(31), 'A'.repeat(129), 'A'.repeat(42) + '%2B'])(
    'asks for a new link when the reset token is malformed (%s)',
    (token) => {
      setup(`/reset-password#token=${token}`);
      expect(screen.getByRole('link', { name: 'Yêu cầu liên kết mới' }).getAttribute('href')).toBe('/forgot-password');
      expect(screen.queryByLabelText('Mật khẩu mới')).toBeNull();
    },
  );
  it('updates the reset token when the fragment changes and strips each fragment from the URL', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: { passwordReset: true } }) }));
    vi.stubGlobal('fetch', fetch);
    const newer = 'B_-'.repeat(42) + 'BB';
    function ResetWithNavigation() {
      const { hash } = useLocation();
      return <>
        <output aria-label="URL fragment">{hash}</output>
        <Link to="/reset-password#token=short">Malformed link</Link>
        <Link to={`/reset-password#token=${newer}`}>New link</Link>
        <Link to="/reset-password">No fragment</Link>
        <ResetPasswordPage />
      </>;
    }
    setup(`/reset-password#token=${'A'.repeat(32)}`, <ResetWithNavigation />);
    expect(screen.getByLabelText('URL fragment').textContent).toBe('');
    expect(screen.getByLabelText('Mật khẩu mới')).toBeTruthy();

    await userEvent.click(screen.getByRole('link', { name: 'No fragment' }));
    expect(screen.getByRole('alert').textContent).toMatch(/không hợp lệ/);
    await userEvent.click(screen.getByRole('link', { name: 'New link' }));
    expect(screen.getByLabelText('Mật khẩu mới')).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Malformed link' }));
    expect(screen.getByLabelText('URL fragment').textContent).toBe('');
    expect(screen.getByRole('alert').textContent).toMatch(/không hợp lệ/);

    await userEvent.click(screen.getByRole('link', { name: 'New link' }));
    expect(screen.getByLabelText('URL fragment').textContent).toBe('');
    await userEvent.type(screen.getByLabelText('Mật khẩu mới'), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText('Nhập lại mật khẩu mới'), 'NewPassw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/reset-password', expect.objectContaining({
      body: JSON.stringify({ token: newer, password: 'NewPassw0rd' }),
    }));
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
