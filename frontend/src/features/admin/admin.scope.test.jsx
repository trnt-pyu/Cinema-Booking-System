// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router';
import { DashboardLayout } from '../../layouts/DashboardLayout.jsx';
import { AdminShowtimesPage } from './AdminShowtimesPage.jsx';
import { AdminPricesPage } from './AdminPricesPage.jsx';
import { getAdminShowtimes, getRooms } from './admin.api.js';

const fixture = vi.hoisted(() => ({ user: { role: 'manager', cinemaIds: [] } }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ user: fixture.user, logout: vi.fn() }) }));
vi.mock('../cinema/cinema.api.js', () => ({ allCinemas: async () => [{ id: 'a', name: 'Rạp A' }, { id: 'b', name: 'Rạp B' }] }));
vi.mock('../movies/movie.api.js', () => ({ getMovies: async () => ({ data: [{ id: 'movie', title: 'Phim', durationMinutes: 90, format: '2D' }] }), getCinemas: async () => [{ id: 'a', name: 'Rạp A' }, { id: 'b', name: 'Rạp B' }] }));
vi.mock('./admin.api.js', () => ({
  getAdminShowtimes: vi.fn(async () => []),
  getRooms: vi.fn(async (cinemaId) => [{ id: `room-${cinemaId}`, name: `Phòng ${cinemaId}`, cinemaId }]),
  createShowtime: vi.fn(), updateShowtimeStatus: vi.fn(), updateShowtimePrices: vi.fn(),
}));

function ScopeProbe() {
  const { assignedCinemaId } = useOutletContext();
  const [value, setValue] = useState('');
  return <><output data-testid="scope-probe">{assignedCinemaId || 'all'}</output><input aria-label="Filter probe" value={value} onChange={e => setValue(e.target.value)} /></>;
}

function renderPage(path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/admin" element={<DashboardLayout />}>
      <Route index element={<ScopeProbe />} />
      <Route path="reports" element={<ScopeProbe />} />
      <Route path="bookings" element={<ScopeProbe />} />
      <Route path="showtimes" element={<AdminShowtimesPage />} />
      <Route path="prices" element={<AdminPricesPage />} />
    </Route>
  </Routes></MemoryRouter></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each(['/admin/showtimes', '/admin/prices'])('does not fetch unscoped management data at %s', async (path) => {
  fixture.user = { role: 'manager', cinemaIds: [] };
  renderPage(path);
  expect(await screen.findByText('Tài khoản quản lý chưa được phân công cụm rạp.')).toBeTruthy();
  expect(getAdminShowtimes).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Tạo Suất Chiếu Mới/ })).toBeNull();
});

it('closes the old cinema form and reloads rooms when the manager switches cinema', async () => {
  fixture.user = { role: 'manager', cinemaIds: ['a', 'b'] };
  const user = userEvent.setup();
  renderPage('/admin/showtimes');
  await user.click(await screen.findByRole('button', { name: /Tạo Suất Chiếu Mới/ }));
  expect(await screen.findByRole('option', { name: /Phòng a/ })).toBeTruthy();
  await user.selectOptions(screen.getByLabelText('Rạp đang quản lý'), 'b');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.click(screen.getByRole('button', { name: /Tạo Suất Chiếu Mới/ }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByRole('option', { name: /Phòng b/ })).toBeTruthy();
  expect(within(dialog).queryByRole('option', { name: /Phòng a/ })).toBeNull();
  expect(getRooms).toHaveBeenCalledWith('b');
});

it('keeps all-cinema scope on reports and bookings only, and scopes single-cinema routes', async () => {
  fixture.user = { role: 'manager', cinemaIds: ['a', 'b'] };
  const user = userEvent.setup();
  renderPage('/admin/reports');
  const selector = () => screen.getByLabelText('Rạp đang quản lý');
  await user.selectOptions(selector(), 'all');
  expect(screen.getByTestId('scope-probe').textContent).toBe('all');
  await user.click(screen.getByRole('link', { name: /Bảng Điều Khiển/ }));
  expect(screen.getByTestId('scope-probe').textContent).toBe('a');
  expect(selector().value).toBe('a');
  expect(within(selector()).queryByRole('option', { name: /Tất cả/ })).toBeNull();
  await user.click(screen.getByRole('link', { name: /Lịch Chiếu Suất/ }));
  await waitFor(() => expect(getAdminShowtimes).toHaveBeenCalledWith(expect.objectContaining({ cinemaId: 'a' })));
  await user.click(screen.getByRole('link', { name: /Bảng Giá Vé/ }));
  expect(selector().value).toBe('a');
  expect(within(selector()).queryByRole('option', { name: /Tất cả/ })).toBeNull();
  await user.selectOptions(selector(), 'b');
  await waitFor(() => expect(getAdminShowtimes).toHaveBeenCalledWith(expect.objectContaining({ cinemaId: 'b' })));
  await user.click(screen.getByRole('link', { name: /Quản Lý Đơn Vé/ }));
  expect(screen.getByTestId('scope-probe').textContent).toBe('b');
  await user.selectOptions(selector(), 'all');
  expect(screen.getByTestId('scope-probe').textContent).toBe('all');
});


it.each(['/admin/reports','/admin/bookings'])('preserves filter state when switching manager scope at %s', async path => {
  fixture.user = { id: 'manager-1', role: 'manager', cinemaIds: ['a','b'] };
  const user = userEvent.setup();
  renderPage(path);
  await user.type(screen.getByLabelText('Filter probe'), 'keep this filter');
  for (const id of ['b','all','a']) {
    await user.selectOptions(screen.getByLabelText('Rạp đang quản lý'), id);
    expect(screen.getByTestId('scope-probe').textContent).toBe(id);
    expect(screen.getByLabelText('Filter probe').value).toBe('keep this filter');
  }
});
