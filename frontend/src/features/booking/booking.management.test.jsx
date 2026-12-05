// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { BookingHistoryPage } from './BookingHistoryPage.jsx';
import { AdminBookingsPage } from '../admin/AdminBookingsPage.jsx';
import { getAdminBookings, getCustomerBookingHistory } from './booking.api.js';

const auth = vi.hoisted(() => ({
  token: 'current-access-token',
  user: { id: 'customer-1', role: 'customer', email: 'customer@example.com' },
}));

vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => auth,
}));

function providers(ui, routeContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[routeContext ? '/admin/bookings' : '/bookings/history']}>
        {routeContext ? (
          <Routes>
            <Route path="/admin" element={<Outlet context={routeContext} />}>
              <Route path="bookings" element={ui} />
            </Route>
          </Routes>
        ) : ui}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const booking = {
  bookingId: '33333333-3333-4333-8333-333333333333',
  referenceCode: 'BK-33333333',
  status: 'confirmed',
  totalAmountVnd: 180000,
  createdAt: '2026-12-01T10:00:00.000Z',
  showtime: {
    showtimeId: '44444444-4444-4444-8444-444444444444',
    startsAt: '2026-12-05T13:00:00.000Z',
    movieTitle: 'Mai',
    cinemaId: '11111111-1111-4111-8111-111111111111',
    cinemaName: 'Cinema A',
    roomName: 'Phòng 1',
  },
  seatCount: 2,
  seats: [
    { label: 'A1', seatType: 'standard', unitPriceVnd: 90000 },
    { label: 'A2', seatType: 'standard', unitPriceVnd: 90000 },
  ],
  items: [],
  customer: {
    type: 'guest',
    displayName: 'Nguyen Van A',
    emailMasked: 'ng*****@example.com',
  },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  auth.token = 'current-access-token';
  auth.user = { id: 'customer-1', role: 'customer', email: 'customer@example.com' };
});

describe('C-08 booking API client', () => {
  it('keeps the access token in headers and serializes customer filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [], pagination: { page: 2, limit: 8, total: 0, totalPages: 0 } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await getCustomerBookingHistory({ status: 'confirmed', page: 2, limit: 8 }, 'token-123');
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/bookings/me?status=confirmed&page=2&limit=8');
    expect(options.headers.Authorization).toBe('Bearer token-123');
  });

  it('uses the scoped admin endpoint and preserves pagination metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 }, summary: {} }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await getAdminBookings({
      cinemaId: booking.showtime.cinemaId,
      status: 'confirmed',
    }, 'manager-token');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/admin/bookings?cinemaId=');
    expect(response.pagination).toEqual(expect.objectContaining({ page: 1, total: 0 }));
  });
});

describe('C-08 booking pages', () => {
  it('renders customer booking history with status, seats and amount', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [booking],
        pagination: { page: 1, limit: 8, total: 1, totalPages: 1 },
      }),
    }));
    providers(<BookingHistoryPage />);
    expect(await screen.findByText('BK-33333333')).toBeTruthy();
    expect(screen.getByText('A1, A2')).toBeTruthy();
    expect(screen.getAllByText('Đã xác nhận').length).toBeGreaterThan(0);
    expect(screen.getByText((_, element) => element?.textContent?.replace(/\s/g, '') === '180.000₫')).toBeTruthy();
  });

  it('renders an explicit empty state for customer history', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [],
        pagination: { page: 1, limit: 8, total: 0, totalPages: 0 },
      }),
    }));
    providers(<BookingHistoryPage />);
    expect(await screen.findByText('Chưa có đơn đặt vé')).toBeTruthy();
  });

  it('renders the error state and retry action when history cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Dịch vụ đặt vé tạm không khả dụng.' } }),
    }));
    providers(<BookingHistoryPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('Dịch vụ đặt vé tạm không khả dụng.');
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
  });

  it('renders the Admin booking table, masked contact and report summary', async () => {
    auth.user = { id: 'admin-1', role: 'admin', email: 'admin@example.com' };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('/cinemas?')) {
        return {
          ok: true,
          json: async () => ({
            data: [{ id: booking.showtime.cinemaId, name: 'Cinema A' }],
            pagination: { totalPages: 1 },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: [booking],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          summary: {
            totalBookings: 1,
            confirmedRevenueVnd: 180000,
            byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 },
          },
        }),
      };
    }));
    providers(<AdminBookingsPage />, { currentRole: 'admin' });
    expect(await screen.findByText('Quản Lý Đơn Đặt Vé')).toBeTruthy();
    expect(await screen.findByText('ng*****@example.com')).toBeTruthy();
    expect(screen.getAllByText('Đã xác nhận').length).toBeGreaterThan(0);
    expect(screen.getByText('Doanh thu đã xác nhận')).toBeTruthy();
  });

  it('blocks the Manager UI when no assigned cinema scope is available', async () => {
    auth.user = { id: 'manager-1', role: 'manager', email: 'manager@example.com' };
    providers(<AdminBookingsPage />, { currentRole: 'manager', assignedCinemaId: '' });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('chưa được phân công cụm rạp'));
  });
});
