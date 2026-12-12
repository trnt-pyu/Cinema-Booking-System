// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminUsersPage } from './AdminUsersPage.jsx';

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ token: 'admin-token', user: { id: 'admin' } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows a validation error and does not create staff with a weak password', async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ data: [], pagination: { totalPages: 0 } }) }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminUsersPage /></QueryClientProvider>);
  await screen.findByText('Tạo tài khoản Staff');
  await userEvent.type(screen.getByLabelText('Email'), 'staff@example.test');
  await userEvent.type(screen.getByLabelText('Mật khẩu ban đầu'), 'abcdefgh');
  await userEvent.click(screen.getByRole('button', { name: 'Tạo Staff' }));
  expect(screen.getByRole('alert').textContent).toContain('Cần chữ hoa, chữ thường và chữ số');
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
});
