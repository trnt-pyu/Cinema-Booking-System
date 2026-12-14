// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Outlet } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardPage } from './DashboardPage.jsx';
import { formatVnd } from '../../lib/format.js';
import { getAdminBookings, getOccupancyReport, getRevenueReport } from './admin.api.js';

vi.mock('./admin.api.js', () => ({
  getRevenueReport: vi.fn(), getOccupancyReport: vi.fn(), getAdminBookings: vi.fn(),
}));
vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({ user: { id: 'qa', role: 'manager' } }),
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function open(currentRole, assignedCinemaId) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><Routes>
      <Route element={<Outlet context={{ currentRole, assignedCinemaId }} />}>
        <Route index element={<DashboardPage />} />
        <Route path="/admin/checkin" element={<p>Soát vé</p>} />
      </Route>
    </Routes></MemoryRouter>
  </QueryClientProvider>);
}

it('uses the active scope for every metric and displays real empty data', async () => {
  getRevenueReport.mockResolvedValue({ summary: { totalRevenueVnd: 0, ticketsSold: 0, confirmedBookings: 0 } });
  getOccupancyReport.mockResolvedValue({ byShowtime: [] });
  getAdminBookings.mockResolvedValue({ data: [] });
  open('manager', 'sg');
  expect(screen.getByRole('status')).toBeTruthy();
  expect(await screen.findByText('Chưa có đơn trong kỳ.')).toBeTruthy();
  for (const fn of [getRevenueReport, getOccupancyReport, getAdminBookings]) {
    expect(fn.mock.calls[0][0].cinemaId).toBe('sg');
  }
});

it('does not display zeroes when the service fails', async () => {
  getRevenueReport.mockRejectedValue(new Error('offline'));
  open('admin');
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('0')).toBeNull();
});

it.each([['staff', 'Soát vé'], ['manager', 'Chưa được phân công rạp.']])('blocks reports for %s without scope', async (role, label) => {
  open(role);
  expect(await screen.findByText(label)).toBeTruthy();
  expect(getRevenueReport).not.toHaveBeenCalled();
  expect(getAdminBookings).not.toHaveBeenCalled();
});

it('displays only future operational screenings and sorts by actual start time', async () => {
  const screening = (id, status, offset, movieArchived = false, bookedSeats = 2) => ({
    showtimeId: id, movieTitle: id, cinemaName: 'Rạp A', roomName: 'Phòng 1',
    startsAt: new Date(Date.now() + offset).toISOString(), status, movieArchived,
    totalSeats: 20, bookedSeats, occupancyRatePercent: bookedSeats * 5,
  });
  getRevenueReport.mockResolvedValue({ summary: { totalRevenueVnd: 823000, ticketsSold: 2, confirmedBookings: 1 } });
  getAdminBookings.mockResolvedValue({ data: [] });
  getOccupancyReport.mockResolvedValue({ byShowtime: [
    screening('Sau', 'on_sale', 7200000), screening('Nháp', 'draft', 3600000),
    screening('Đã qua', 'on_sale', -3600000), screening('Trước', 'on_sale', 3600000),
    screening('Đã chiếu', 'completed', 3600000), screening('Đã hủy', 'cancelled', 3600000),
    screening('Lưu trữ còn vé', 'on_sale', 10800000, true),
    screening('Lưu trữ chưa bán', 'on_sale', 3600000, true, 0),
  ] });
  open('manager', 'sg');
  const first = await screen.findByText('Trước');
  const second = screen.getByText('Sau');
  expect(first.compareDocumentPosition(second) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('Lưu trữ còn vé')).toBeTruthy();
  expect(screen.getByText('Đã lưu trữ · Có vé đã bán')).toBeTruthy();
  for (const title of ['Nháp', 'Đã qua', 'Đã chiếu', 'Đã hủy', 'Lưu trữ chưa bán']) {
    expect(screen.queryByText(title)).toBeNull();
  }
});

it('refreshes actual KPI values after a transaction and does not invent values from invalid data', async () => {
  getRevenueReport.mockResolvedValueOnce({ summary: { totalRevenueVnd: 823000, ticketsSold: 2, confirmedBookings: 1 } })
    .mockResolvedValueOnce({ summary: { totalRevenueVnd: 0, ticketsSold: 0, confirmedBookings: 0 } })
    .mockResolvedValueOnce({ summary: { totalRevenueVnd: null, ticketsSold: 0, confirmedBookings: 0 } });
  getAdminBookings.mockResolvedValue({ data: [] });
  getOccupancyReport.mockResolvedValue({ byShowtime: [] });
  open('manager', 'sg');
  const displayedVnd = (value) => formatVnd(value).replace(/\s+/g, ' ').trim();
  expect(await screen.findByText(displayedVnd(823000))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
  expect(await screen.findByText(displayedVnd(0))).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Làm mới' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(displayedVnd(0))).toBeNull();
});
