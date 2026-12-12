// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { AdminBookingsPage } from './AdminBookingsPage.jsx';
import { BookingService } from '../../../../backend/src/modules/booking/booking.service.js';

const authFixture = vi.hoisted(() => ({
  token: 'jwt-token',
  user: { id: 'admin-1', role: 'admin', email: 'admin@example.test' },
  outletContext: { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] },
}));

vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({
    token: authFixture.token,
    user: authFixture.user,
  }),
}));

vi.mock('../cinema/cinema.api.js', () => ({
  allCinemas: vi.fn(async () => [
    { id: 'c-1', name: 'CGV Vincom' },
    { id: 'c-2', name: 'BHD Bitexco' },
    { id: 'c-3', name: 'Galaxy Nguyễn Du' },
  ]),
}));

function WrapperLayout() {
  return <Outlet context={authFixture.outletContext} />;
}

function renderBookingsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <Routes>
          <Route element={<WrapperLayout />}>
            <Route path="/admin/bookings" element={<AdminBookingsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AdminBookingsPage', () => {
  it('renders summary, booking rows, filters, date validation, and read-only Booking Detail modal without leaking PII/credentials', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            bookingId: 'bk-1',
            referenceCode: 'BK-20261206-0001',
            status: 'confirmed',
            totalAmountVnd: 259000,
            createdAt: '2026-12-06T03:00:00.000Z',
            showtime: {
              showtimeId: 'st-1',
              startsAt: '2026-12-06T12:00:00.000Z',
              movieTitle: 'Mai',
              cinemaId: 'c-1',
              cinemaName: 'CGV Vincom',
              roomName: 'Phòng 1',
            },
            seatCount: 2,
            seats: [
              { label: 'A1', seatType: 'standard', unitPriceVnd: 90000 },
              { label: 'A2', seatType: 'standard', unitPriceVnd: 90000 },
            ],
            items: [
              { name: 'Combo đơn', quantity: 1, unitPriceVnd: 79000 },
            ],
            payment: {
              status: 'succeeded',
              confirmationStatus: 'confirmed',
            },
            tickets: {
              count: 2,
              byStatus: { valid: 2, used: 0, cancelled: 0 },
            },
            customer: {
              type: 'guest',
              displayName: 'Nguyễn Khách',
              emailMasked: 'gu***@example.com',
            },
          },
        ],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        summary: {
          totalBookings: 1,
          confirmedRevenueVnd: 259000,
          byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    renderBookingsPage();

    expect(await screen.findByText('BK-20261206-0001')).toBeTruthy();
    expect(screen.getByText('gu***@example.com')).toBeTruthy();
    expect(screen.getByText('Mai')).toBeTruthy();
    const bookingRow = screen.getByText('BK-20261206-0001').closest('tr');
    const confirmedBadge = within(bookingRow).getByText('Đã xác nhận');
    expect(confirmedBadge.className).toContain('bg-emerald-50');
    expect(confirmedBadge.className).toContain('text-emerald-800');

    // Open detail modal
    await user.click(screen.getByRole('button', { name: /Chi tiết/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/A1/)).toBeTruthy();
    expect(within(dialog).getByText(/Combo đơn/)).toBeTruthy();
    expect(within(dialog).getByText('Thành công')).toBeTruthy();
    expect(within(dialog).getByText('Đã đồng bộ')).toBeTruthy();
    expect(within(dialog).getByText(/2 vé \(2 hợp lệ · 0 đã dùng · 0 đã hủy\)/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /Xác nhận|Hoàn tiền|Hủy đơn/i })).toBeNull();
    await user.keyboard('{Escape}');

    // Date validation blocks invalid range fromDate > toDate
    const callsBeforeInvalidDate = fetchMock.mock.calls.length;
    await user.type(screen.getByLabelText('Từ ngày'), '2026-12-10');
    await user.type(screen.getByLabelText('Đến ngày'), '2026-12-01');
    expect(await screen.findByText(/Ngày kết thúc phải bằng hoặc sau ngày bắt đầu/i)).toBeTruthy();
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBe(callsBeforeInvalidDate + 1);
    });
  });

  it('scopes Manager to assigned cinemas and blocks unscoped Manager without fetching', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        summary: { totalBookings: 0, confirmedRevenueVnd: 0, byStatus: { pending: 0, confirmed: 0, cancelled: 0, expired: 0 } },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    authFixture.user = { id: 'mgr-1', role: 'manager', cinemaIds: [] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: '', assignedCinemaIds: [] };
    renderBookingsPage();

    expect(await screen.findByText(/chưa được phân công cụm rạp/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    cleanup();
    authFixture.user = { id: 'mgr-2', role: 'manager', cinemaIds: ['c-1', 'c-2'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-1', assignedCinemaIds: ['c-1', 'c-2'] };
    renderBookingsPage();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const cinemaSelect = screen.getByLabelText('Cụm rạp');
    expect(await within(cinemaSelect).findByRole('option', { name: 'CGV Vincom' })).toBeTruthy();
    expect(within(cinemaSelect).getByRole('option', { name: 'BHD Bitexco' })).toBeTruthy();
    expect(within(cinemaSelect).queryByRole('option', { name: 'Galaxy Nguyễn Du' })).toBeNull();
  });

  it('displays ErrorState with retry button when API fails', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    let shouldFail = true;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (shouldFail) {
        return { ok: false, status: 403, json: async () => ({ error: { message: 'Không có quyền.' } }) };
      }
      return {
        ok: true,
        json: async () => ({
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          summary: { totalBookings: 0, confirmedRevenueVnd: 0, byStatus: { pending: 0, confirmed: 0, cancelled: 0, expired: 0 } },
        }),
      };
    }));

    const user = userEvent.setup();
    renderBookingsPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/Không có booking phù hợp/i)).toBeTruthy();
  });

  it('isolates TanStack Query cache across different manager accounts and assigned cinema scopes', async () => {
    const fetchMock = vi.fn(async () => {
      const currentId = authFixture.user.id;
      const refCode = currentId === 'mgr-a' ? 'BK-MGR-A' : 'BK-MGR-B';
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              bookingId: `bk-${currentId}`,
              referenceCode: refCode,
              status: 'confirmed',
              totalAmountVnd: 100000,
              createdAt: '2026-12-01T10:00:00.000Z',
              cinema: { id: currentId === 'mgr-a' ? 'c-1' : 'c-2', name: currentId === 'mgr-a' ? 'CGV Vincom' : 'BHD Bitexco' },
              movie: { id: 'm-1', title: 'Mai' },
              showtime: { id: 'st-1', startsAt: '2026-12-01T12:00:00.000Z', format: '2D' },
              customer: { type: 'registered', displayName: currentId },
              seats: [{ label: 'A1', seatType: 'standard', unitPriceVnd: 100000 }],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          summary: { totalBookings: 1, confirmedRevenueVnd: 100000, byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 } },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderWithSharedClient = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <AdminBookingsPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );

    authFixture.user = { id: 'mgr-a', role: 'manager', cinemaIds: ['c-1'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-1', assignedCinemaIds: ['c-1'] };
    renderWithSharedClient();
    expect(await screen.findByText('BK-MGR-A')).toBeTruthy();

    cleanup();
    authFixture.user = { id: 'mgr-b', role: 'manager', cinemaIds: ['c-2'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-2', assignedCinemaIds: ['c-2'] };
    renderWithSharedClient();
    expect(await screen.findByText('BK-MGR-B')).toBeTruthy();
    expect(screen.queryByText('BK-MGR-A')).toBeNull();
  });

  it('suppresses EmptyState when fromDate > toDate and uses Thành viên fallback in modal for registered users', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            bookingId: 'bk-reg-1',
            referenceCode: 'BK-REG-1',
            status: 'confirmed',
            totalAmountVnd: 100000,
            createdAt: '2026-12-01T10:00:00.000Z',
            showtime: { movieTitle: 'Mai', cinemaName: 'CGV Vincom', roomName: 'Phòng 1', startsAt: '2026-12-01T12:00:00.000Z' },
            customer: { type: 'registered', displayName: null, emailMasked: 'u***@test.com' },
            seats: [{ label: 'A1', seatType: 'standard', unitPriceVnd: 100000 }],
          },
        ],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        summary: { totalBookings: 1, confirmedRevenueVnd: 100000, byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 } },
      }),
    })));

    const user = userEvent.setup();
    renderBookingsPage();

    expect(await screen.findByText('BK-REG-1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Khách hàng: Thành viên/)).toBeTruthy();
    // The shared dialog now exposes an accessible icon close and a visible footer close.
    const closeButtons = within(dialog).getAllByRole('button', { name: 'Đóng', exact: true });
    expect(closeButtons).toHaveLength(2);
    const footerClose = within(dialog).getByText('Đóng', { selector: 'button', exact: true });
    expect(closeButtons).toContain(footerClose);
    await user.click(footerClose);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Reopen and verify the accessible icon close independently of button order.
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const reopenedDialog = await screen.findByRole('dialog');
    const reopenedFooterClose = within(reopenedDialog).getByText('Đóng', { selector: 'button', exact: true });
    const iconClose = within(reopenedDialog).getAllByRole('button', { name: 'Đóng', exact: true })
      .filter((button) => button !== reopenedFooterClose);
    expect(iconClose).toHaveLength(1);
    await user.click(iconClose[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.type(screen.getByLabelText('Từ ngày'), '2026-12-10');
    await user.type(screen.getByLabelText('Đến ngày'), '2026-12-01');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Không có booking phù hợp/i)).toBeNull();
  });

  it('sends query, status, cinemaId filter params and paginates with Trang sau / Trang trước', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    const fetchMock = vi.fn(async (url) => {
      const parsed = new URL(String(url), 'http://localhost');
      const currentPage = Number(parsed.searchParams.get('page') || '1');
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              bookingId: `bk-page-${currentPage}`,
              referenceCode: `BK-PAGE-${currentPage}`,
              status: parsed.searchParams.get('status') || 'confirmed',
              totalAmountVnd: 120000,
              createdAt: '2026-12-06T03:00:00.000Z',
              showtime: { movieTitle: 'Mai', cinemaName: 'CGV Vincom', roomName: 'Phòng 1', startsAt: '2026-12-06T12:00:00.000Z' },
              customer: { type: 'guest', displayName: 'Khách', emailMasked: 'k***@test.com' },
              seats: [{ label: 'B1', seatType: 'standard', unitPriceVnd: 120000 }],
            },
          ],
          pagination: { page: currentPage, limit: 20, total: 35, totalPages: 2 },
          summary: { totalBookings: 35, confirmedRevenueVnd: 120000, byStatus: { pending: 0, confirmed: 35, cancelled: 0, expired: 0 } },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    renderBookingsPage();

    expect(await screen.findByText('BK-PAGE-1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    expect(await screen.findByText('BK-PAGE-2')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('page=2'))).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Trang trước' }));
    expect(await screen.findByText('BK-PAGE-1')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Trạng thái'), 'pending');
    await user.selectOptions(screen.getByLabelText('Cụm rạp'), 'c-2');
    await user.type(screen.getByLabelText('Mã đặt vé'), 'BK-99');

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => {
          const s = String(u);
          return s.includes('status=pending') && s.includes('cinemaId=c-2') && s.includes('query=BK-99');
        }),
      ).toBe(true);
    });
  });

  it('closes Booking Detail modal and clears stale metadata when switching accounts in-place', async () => {
    const fetchMock = vi.fn(async () => {
      const currentId = authFixture.user.id;
      const isMgrA = currentId === 'mgr-a';
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              bookingId: isMgrA ? 'bk-a' : 'bk-b',
              referenceCode: isMgrA ? 'BK-MODAL-A' : 'BK-MODAL-B',
              status: 'confirmed',
              totalAmountVnd: isMgrA ? 150000 : 220000,
              createdAt: '2026-12-06T03:00:00.000Z',
              showtime: {
                movieTitle: isMgrA ? 'Mai' : 'Dune',
                cinemaName: isMgrA ? 'CGV Vincom' : 'BHD Bitexco',
                roomName: 'Phòng 1',
                startsAt: '2026-12-06T12:00:00.000Z',
              },
              customer: {
                type: 'guest',
                displayName: isMgrA ? 'Khách Rạp A' : 'Khách Rạp B',
                emailMasked: isMgrA ? 'a***@test.com' : 'b***@test.com',
              },
              seats: [{ label: isMgrA ? 'A1' : 'B2', seatType: 'standard', unitPriceVnd: isMgrA ? 150000 : 220000 }],
              items: [],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          summary: { totalBookings: 1, confirmedRevenueVnd: isMgrA ? 150000 : 220000, byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 } },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const buildTree = () => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/bookings']}>
          <Routes>
            <Route element={<WrapperLayout />}>
              <Route path="/admin/bookings" element={<AdminBookingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    authFixture.user = { id: 'mgr-a', role: 'manager', cinemaIds: ['c-1'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-1', assignedCinemaIds: ['c-1'] };

    const user = userEvent.setup();
    const { rerender } = render(buildTree());

    expect(await screen.findByText('BK-MODAL-A')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const dialogA = await screen.findByRole('dialog');
    expect(within(dialogA).getByText(/Chi tiết đơn đặt vé BK-MODAL-A/)).toBeTruthy();
    expect(within(dialogA).getByText(/Khách Rạp A/)).toBeTruthy();

    // Switch account in-place while modal is open
    authFixture.user = { id: 'mgr-b', role: 'manager', cinemaIds: ['c-2'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-2', assignedCinemaIds: ['c-2'] };
    rerender(buildTree());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Chi tiết đơn đặt vé BK-MODAL-A/)).toBeNull();
    expect(await screen.findByText('BK-MODAL-B')).toBeTruthy();

    // Switching back to mgr-a must not resurrect the previously opened modal
    authFixture.user = { id: 'mgr-a', role: 'manager', cinemaIds: ['c-1'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-1', assignedCinemaIds: ['c-1'] };
    rerender(buildTree());

    expect(await screen.findByText('BK-MODAL-A')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes Booking Detail modal when Manager assigned cinema scope changes or is revoked', async () => {
    const fetchMock = vi.fn(async () => {
      const scope = authFixture.outletContext.assignedCinemaIds;
      const isDualScope = scope.includes('c-1');
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              bookingId: isDualScope ? 'bk-c1' : 'bk-c2',
              referenceCode: isDualScope ? 'BK-SCOPE-C1' : 'BK-SCOPE-C2',
              status: 'confirmed',
              totalAmountVnd: 180000,
              createdAt: '2026-12-06T03:00:00.000Z',
              showtime: {
                movieTitle: 'Mai',
                cinemaName: isDualScope ? 'CGV Vincom' : 'BHD Bitexco',
                roomName: 'Phòng 1',
                startsAt: '2026-12-06T12:00:00.000Z',
              },
              customer: {
                type: 'registered',
                displayName: isDualScope ? 'Khách C1' : 'Khách C2',
                emailMasked: 'm***@test.com',
              },
              seats: [{ label: 'C1', seatType: 'vip', unitPriceVnd: 180000 }],
              items: [],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          summary: { totalBookings: 1, confirmedRevenueVnd: 180000, byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 } },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const buildTree = () => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/bookings']}>
          <Routes>
            <Route element={<WrapperLayout />}>
              <Route path="/admin/bookings" element={<AdminBookingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    authFixture.user = { id: 'mgr-scope', role: 'manager', cinemaIds: ['c-1', 'c-2'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-1', assignedCinemaIds: ['c-1', 'c-2'] };

    const user = userEvent.setup();
    const { rerender } = render(buildTree());

    expect(await screen.findByText('BK-SCOPE-C1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Chi tiết đơn đặt vé BK-SCOPE-C1/)).toBeTruthy();

    // Narrow Manager scope from ['c-1', 'c-2'] to ['c-2'] while modal is open
    authFixture.user = { id: 'mgr-scope', role: 'manager', cinemaIds: ['c-2'] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: 'c-2', assignedCinemaIds: ['c-2'] };
    rerender(buildTree());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Chi tiết đơn đặt vé BK-SCOPE-C1/)).toBeNull();
    expect(await screen.findByText('BK-SCOPE-C2')).toBeTruthy();

    // Open modal again, then revoke all cinema assignments
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();

    authFixture.user = { id: 'mgr-scope', role: 'manager', cinemaIds: [] };
    authFixture.outletContext = { currentRole: 'manager', assignedCinemaId: '', assignedCinemaIds: [] };
    rerender(buildTree());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText(/chưa được phân công cụm rạp/i)).toBeTruthy();
  });

  it('sends sortBy/sortOrder params and resets all active filters via Xóa bộ lọc', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        summary: { totalBookings: 0, confirmedRevenueVnd: 0, byStatus: { pending: 0, confirmed: 0, cancelled: 0, expired: 0 } },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    renderBookingsPage();
    await screen.findByText(/Không có booking phù hợp/i);

    await user.selectOptions(screen.getByLabelText('Trạng thái'), 'confirmed');
    await user.selectOptions(screen.getByLabelText('Sắp xếp'), 'totalAmountVnd:desc');

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => {
        const s = String(u);
        return s.includes('status=confirmed') && s.includes('sortBy=totalAmountVnd') && s.includes('sortOrder=desc');
      })).toBe(true);
    });

    const callsBeforeReset = fetchMock.mock.calls.length;
    await user.click(screen.getByRole('button', { name: /Xóa bộ lọc/i }));
    expect(screen.getByLabelText('Trạng thái').value).toBe('');
    expect(screen.getByLabelText('Sắp xếp').value).toBe('createdAt:desc');
    expect(screen.queryByRole('button', { name: /Xóa bộ lọc/i })).toBeNull();
    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeReset);
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0] || '');
      expect(lastUrl).toContain('/admin/bookings');
      expect(lastUrl).not.toContain('status=');
      expect(lastUrl).not.toContain('sortBy=');
      expect(lastUrl).not.toContain('sortOrder=');
    });
  });

  it('renders real BookingService.serializeBooking output without exposing raw PII or payment/ticket secrets', async () => {
    authFixture.user = { id: 'admin-1', role: 'admin', email: 'admin@example.test' };
    authFixture.outletContext = { currentRole: 'admin', assignedCinemaId: '', assignedCinemaIds: [] };

    const serializer = new BookingService(null);
    const serialized = serializer.serializeBooking({
      booking_id: 'bk-real-1',
      reference_code: 'BK-REAL-0001',
      status: 'confirmed',
      total_amount_vnd: 259000,
      created_at: '2026-12-06T03:00:00.000Z',
      showtime_id: 'st-real-1',
      starts_at: '2026-12-06T12:00:00.000Z',
      movie_title: 'Mai',
      cinema_id: 'c-1',
      cinema_name: 'CGV Vincom',
      room_name: 'Phòng 1',
      user_id: null,
      guest_full_name: 'Trần Văn Khách',
      guest_email: 'secret.guest@example.com',
      guest_phone: '0909123456',
      seats: [{ row_label: 'A', seat_number: 1, seat_type: 'standard', unit_price_vnd: 180000 }],
      items: [{ product_name: 'Combo đơn', quantity: 1, unit_price_vnd: 79000 }],
      payment: {
        payment_status: 'succeeded',
        confirmation_status: 'completed',
        provider_reference: 'SIM_SECRET_REF_999',
        idempotency_key: 'idem-secret-key',
      },
      tickets: [{ status: 'valid', qr_token_hash: 'secret-qr-hash', manual_code_hash: 'secret-manual-hash' }],
    }, { includeContact: true });

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [serialized],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        summary: { totalBookings: 1, confirmedRevenueVnd: 259000, byStatus: { pending: 0, confirmed: 1, cancelled: 0, expired: 0 } },
      }),
    })));

    const user = userEvent.setup();
    renderBookingsPage();

    expect(await screen.findByText('BK-REAL-0001')).toBeTruthy();
    expect(screen.getByText('se**********@example.com')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Trần Văn Khách/)).toBeTruthy();
    expect(within(dialog).getByText(/Ghế A1/)).toBeTruthy();
    expect(within(dialog).getByText(/Combo đơn/)).toBeTruthy();
    expect(within(dialog).getByText('Thành công')).toBeTruthy();
    expect(within(dialog).getByText('Đã đồng bộ')).toBeTruthy();
    expect(within(dialog).getByText(/1 vé \(1 hợp lệ · 0 đã dùng · 0 đã hủy\)/)).toBeTruthy();

    const fullText = document.body.textContent;
    expect(fullText).not.toContain('secret.guest@example.com');
    expect(fullText).not.toContain('0909123456');
    expect(fullText).not.toContain('SIM_SECRET_REF_999');
    expect(fullText).not.toContain('idem-secret-key');
    expect(fullText).not.toContain('secret-qr-hash');
    expect(fullText).not.toContain('secret-manual-hash');
  });
});
