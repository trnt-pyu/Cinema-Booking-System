// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Outlet } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardPage } from './DashboardPage.jsx';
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
