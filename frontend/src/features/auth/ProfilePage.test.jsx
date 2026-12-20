// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProfilePage } from './AuthPages.jsx';
import { request } from './auth.api.js';

const updateContact = vi.fn();
vi.mock('./AuthProvider.jsx', () => ({
  useAuth: () => ({ user: { id: 'a', role: 'customer' }, token: 'session', updateContact }),
}));
vi.mock('./auth.api.js', () => ({ request: vi.fn(), authRequest: vi.fn() }));

describe('CineNova profile', () => {
  afterEach(cleanup);
  it('validates contact data and sends no privileged attributes', async () => {
    const user = userEvent.setup();
    let profile = { id: 'a', role: 'customer', email: 'qa@example.invalid', emailVerified: true };
    request.mockImplementation(async (_, options) => {
      if (options.method === 'PATCH') profile = { ...profile, ...options.body };
      return profile;
    });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ProfilePage /></MemoryRouter></QueryClientProvider>);
    await user.click(await screen.findByText('Chỉnh sửa hồ sơ'));
    await user.type(screen.getByRole('textbox', { name: /Họ và tên/ }), 'Hà An');
    const phone = screen.getByRole('textbox', { name: /Số điện thoại/ });
    await user.type(phone, 'invalid');
    await user.click(screen.getByText('Lưu thay đổi'));
    await screen.findByText(/Nhập từ 8/);
    expect(request).toHaveBeenCalledTimes(1);
    await user.clear(phone);
    await user.type(phone, '0900000000');
    await user.click(screen.getByText('Lưu thay đổi'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'Hà An' })));
    expect(request).toHaveBeenCalledWith('/users/me', { method: 'PATCH', token: 'session', body: { fullName: 'Hà An', phone: '0900000000' } });
    expect(await screen.findByText('Đã cập nhật hồ sơ.')).toBeTruthy();
  });
  it('keeps the profile links at least 24px high (WCAG 2.5.8 target size)', async () => {
    request.mockResolvedValue({ id: 'a', role: 'customer', email: 'qa@example.invalid', emailVerified: true });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ProfilePage /></MemoryRouter></QueryClientProvider>);
    // jsdom has no layout, so check the classes that set the target height.
    for (const name of ['Lịch sử đặt vé', 'Đổi mật khẩu qua email']) {
      const link = await screen.findByRole('link', { name });
      for (const className of ['inline-flex', 'items-center', 'min-h-6']) expect(link.classList.contains(className)).toBe(true);
    }
  });
});
