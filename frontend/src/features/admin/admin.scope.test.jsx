// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router';
import { DashboardLayout } from '../../layouts/DashboardLayout.jsx';
import { AdminShowtimesPage } from './AdminShowtimesPage.jsx';
import { AdminPricesPage } from './AdminPricesPage.jsx';
import { getAdminShowtimes, getRooms, getRevenueReport, getOccupancyReport, getAdminBookings } from './admin.api.js';
import { AdminReportsPage } from './AdminReportsPage.jsx';
import { AdminBookingsPage } from './AdminBookingsPage.jsx';

const fixture = vi.hoisted(() => ({ user: { role: 'manager', cinemaIds: [] } }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ user: fixture.user, logout: vi.fn() }) }));
vi.mock('../cinema/cinema.api.js', () => ({ allCinemas: async () => [{ id: 'a', name: 'Rạp A' }, { id: 'b', name: 'Rạp B' }] }));
vi.mock('../movies/movie.api.js', () => ({ getMovies: async () => ({ data: [{ id: 'movie', title: 'Phim', durationMinutes: 90, format: '2D' }] }), getCinemas: async () => [{ id: 'a', name: 'Rạp A' }, { id: 'b', name: 'Rạp B' }] }));
vi.mock('./admin.api.js', () => ({
  getAdminShowtimes: vi.fn(async () => []),
  getRooms: vi.fn(async (cinemaId) => [{ id: `room-${cinemaId}`, name: `Phòng ${cinemaId}`, cinemaId }]),
  createShowtime: vi.fn(), updateShowtimeStatus: vi.fn(), updateShowtimePrices: vi.fn(),
  getRevenueReport: vi.fn(async () => ({ byMovie: [], byCinema: [], byDate: [] })),
  getOccupancyReport: vi.fn(async () => ({ byShowtime: [], byCinema: [] })),
  getAdminBookings: vi.fn(async filters => ({
    data: [{ bookingId: 'booking-' + (filters.cinemaId || 'all'), referenceCode: 'BK-TEST', status: 'confirmed', totalAmountVnd: 90000,
      createdAt: '2026-06-01T00:00:00Z', showtime: { movieTitle: 'Phim', cinemaId: filters.cinemaId, startsAt: '2026-06-02T00:00:00Z' } }],
    pagination: { page: filters.page, limit: 20, total: 40, totalPages: 2 },
  })),
}));

function ScopeProbe() {
  const { assignedCinemaId } = useOutletContext();
  const [value, setValue] = useState('');
  return <><output data-testid="scope-probe">{assignedCinemaId || 'all'}</output><input aria-label="Filter probe" value={value} onChange={e => setValue(e.target.value)} /></>;
}

function renderPage(path, actual = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/admin" element={<DashboardLayout />}>
      <Route index element={<ScopeProbe />} />
      <Route path="reports" element={actual ? <AdminReportsPage /> : <ScopeProbe />} />
      <Route path="bookings" element={actual ? <AdminBookingsPage /> : <ScopeProbe />} />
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


it('preserves report movie/date filters in the real page and fetches the new cinema scope', async () => {
  fixture.user = { id: 'manager-1', role: 'manager', cinemaIds: ['a','b'] };
  const user = userEvent.setup();
  const { container } = renderPage('/admin/reports', true);
  await screen.findByRole('option', { name: 'Phim' });
  await user.selectOptions(container.querySelector('#report-filter-movie'), 'movie');
  fireEvent.change(container.querySelector('#report-filter-start-date'), { target: { value: '2026-01-01' } });
  fireEvent.change(container.querySelector('#report-filter-end-date'), { target: { value: '2026-12-01' } });
  await user.selectOptions(container.querySelector('#report-filter-cinema'), 'b');
  expect(container.querySelector('#report-filter-movie').value).toBe('movie');
  expect(container.querySelector('#report-filter-start-date').value).toBe('2026-01-01');
  expect(container.querySelector('#report-filter-end-date').value).toBe('2026-12-01');
  await waitFor(() => expect(getRevenueReport).toHaveBeenCalledWith(expect.objectContaining({
    cinemaId: 'b', movieId: 'movie', startDate: '2026-01-01', endDate: '2026-12-01',
  }), 'manager'));
  await user.selectOptions(screen.getByLabelText('Rạp đang quản lý'), 'all');
  expect(container.querySelector('#report-filter-start-date').value).toBe('2026-01-01');
  await waitFor(() => expect(getOccupancyReport).toHaveBeenCalledWith(expect.objectContaining({
    cinemaId: undefined, movieId: 'movie', fromDate: '2026-01-01', toDate: '2026-12-01',
  })));
});

it('preserves booking search, status, dates and sort on cinema change while resetting page', async () => {
  fixture.user = { id: 'manager-1', role: 'manager', cinemaIds: ['a','b'] };
  const user = userEvent.setup();
  const { container } = renderPage('/admin/bookings', true);
  const field = id => container.querySelector('#booking-filter-' + id);
  await user.type(field('query'), 'BK-TEST');
  await user.selectOptions(field('status'), 'confirmed');
  fireEvent.change(field('from-date'), { target: { value: '2026-01-01' } });
  fireEvent.change(field('to-date'), { target: { value: '2026-12-01' } });
  await user.selectOptions(field('sort'), 'totalAmountVnd:desc');
  await user.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() => expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({ cinemaId: 'a', page: 2 }), undefined));
  await user.selectOptions(screen.getByLabelText('Rạp đang quản lý'), 'b');
  for (const [id, value] of Object.entries({ query: 'BK-TEST', status: 'confirmed', 'from-date': '2026-01-01', 'to-date': '2026-12-01', sort: 'totalAmountVnd:desc' })) {
    expect(field(id).value).toBe(value);
  }
  await waitFor(() => expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({
    cinemaId: 'b', query: 'BK-TEST', status: 'confirmed', fromDate: '2026-01-01', toDate: '2026-12-01', sortBy: 'totalAmountVnd', sortOrder: 'desc', page: 1,
  }), undefined));
  expect((await screen.findByRole('button', { name: 'Trang trước' })).disabled).toBe(true);
  await user.selectOptions(field('cinema'), '');
  expect(field('query').value).toBe('BK-TEST');
  await waitFor(() => expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({
    cinemaId: undefined, query: 'BK-TEST', status: 'confirmed', page: 1,
  }), undefined));
});

it('keeps the closed mobile sidebar out of the tab order and restores it when opened', async () => {
  fixture.user = { role: 'admin', cinemaIds: [] };
  const user = userEvent.setup();
  const { container } = renderPage('/admin');
  const aside = container.querySelector('aside');
  expect(aside.classList.contains('invisible')).toBe(true);
  expect(aside.classList.contains('md:visible')).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
  expect(aside.classList.contains('invisible')).toBe(false);
});

it('returns focus to the visible toggle when the mobile sidebar closes', async () => {
  fixture.user = { role: 'admin', cinemaIds: [] };
  const user = userEvent.setup();
  renderPage('/admin');
  const toggle = screen.getByRole('button', { name: 'Toggle sidebar' });
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: 'Đóng menu' }));
  expect(document.activeElement).toBe(toggle);
  await user.click(toggle);
  await user.click(screen.getByRole('link', { name: /Báo Cáo Doanh Thu/ }));
  expect(document.activeElement).toBe(toggle);
});
