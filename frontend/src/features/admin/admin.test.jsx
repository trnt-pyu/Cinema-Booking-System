// @vitest-environment jsdom
import { Suspense } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMovie,
  updateMovie,
  deleteMovie,
  getAdminShowtimes,
  createShowtime,
  updateShowtimeStatus,
  updateShowtimePrices,
  getRevenueReport,
  getOccupancyReport,
  getRooms,
  setAdminAccessToken,
  getCurrentUserFromToken,
  FALLBACK_ROOMS,
} from './admin.api.js';
import { AdminMoviesPage } from './AdminMoviesPage.jsx';
import { AdminShowtimesPage } from './AdminShowtimesPage.jsx';
import { AdminPricesPage } from './AdminPricesPage.jsx';
import { AdminReportsPage } from './AdminReportsPage.jsx';
import { routes } from '../../app/router.jsx';
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx';
import { PublicLayout } from '../../layouts/PublicLayout.jsx';

const apiOverrides = {
  getMovies: null,
  getAdminShowtimes: null,
};

vi.mock('./admin.api.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getAdminShowtimes: (...args) => (
      apiOverrides.getAdminShowtimes
        ? apiOverrides.getAdminShowtimes(...args)
        : actual.getAdminShowtimes(...args)
    ),
  };
});

vi.mock('../movies/movie.api.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getMovies: (...args) => (
      apiOverrides.getMovies
        ? apiOverrides.getMovies(...args)
        : actual.getMovies(...args)
    ),
  };
});

function renderWithProviders(ui) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

function renderDomWithProviders(ui) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  apiOverrides.getMovies = null;
  apiOverrides.getAdminShowtimes = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Role B Admin Modules (Issues B-06, B-07, B-08)', () => {
  describe('admin.api.js Functions', () => {
    it('creates a new movie with complete fields', async () => {
      const payload = {
        title: 'Phim Test Admin Mới',
        durationMinutes: 110,
        genre: 'Kinh dị',
        rating: 'T18',
        format: '2D',
      };
      const created = await createMovie(payload);
      expect(created).toBeDefined();
      expect(created.title).toBe(payload.title);
      expect(created.durationMinutes).toBe(110);
      expect(created.status).toBe('now_showing');
    });

    it('updates movie details', async () => {
      const updated = await updateMovie('11111111-1111-4111-8111-111111111111', {
        title: 'Mai (Bản Đặc Biệt)',
        status: 'ended',
      });
      expect(updated.title).toBe('Mai (Bản Đặc Biệt)');
      expect(updated.status).toBe('ended');
    });

    it('deletes a movie successfully', async () => {
      const result = await deleteMovie('66666666-6666-4666-8666-666666666666');
      expect(result).toBe(true);
    });

    it('fetches admin showtimes', async () => {
      const showtimes = await getAdminShowtimes();
      expect(Array.isArray(showtimes)).toBe(true);
      expect(showtimes.length).toBeGreaterThan(0);
    });

    it('paginates through >100 admin showtimes per status and preserves filters without duplicates', async () => {
      const makeShowtime = (n) => ({
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        status: 'on_sale',
        cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
      });
      const page1 = Array.from({ length: 100 }, (_, i) => makeShowtime(i + 1));
      const page2 = [makeShowtime(100), ...Array.from({ length: 5 }, (_, i) => makeShowtime(101 + i))];
      const fetchMock = vi.fn().mockImplementation(async (url, options) => {
        const parsed = new URL(String(url), 'http://localhost');
        expect(parsed.pathname).toBe('/api/v1/admin/showtimes');
        expect(options.headers.Authorization).toBe('Bearer test-management-token');
        expect(parsed.searchParams.get('status')).toBe('on_sale');
        expect(parsed.searchParams.get('cinemaId')).toBe('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');
        const page = Number(parsed.searchParams.get('page'));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: page === 1 ? page1 : page2,
            pagination: { page, limit: 100, total: 105, totalPages: 2 },
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);
      setAdminAccessToken('test-management-token');
      try {
        const result = await getAdminShowtimes({
          status: 'on_sale',
          cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result).toHaveLength(105);
        expect(new Set(result.map((s) => s.id)).size).toBe(105);
      } finally {
        setAdminAccessToken(null);
        vi.unstubAllGlobals();
      }
    });

    it('throws PAGINATION_LIMIT_EXCEEDED instead of returning truncated data when showtimes exceed 20 pages (>2000 records)', async () => {
      const fetchMock = vi.fn().mockImplementation(async (url) => {
        const parsed = new URL(String(url), 'http://localhost');
        const page = Number(parsed.searchParams.get('page'));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ id: `st-p${page}` }],
            pagination: { page, limit: 100, total: 2100, totalPages: 21 },
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);
      try {
        await expect(getAdminShowtimes({ status: 'on_sale' })).rejects.toMatchObject({
          code: 'PAGINATION_LIMIT_EXCEEDED',
        });
        expect(fetchMock).toHaveBeenCalledTimes(20);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('detects schedule conflict 409 SHOWTIME_OVERLAP on overlapping showtime', async () => {
      // Suất showtime-001 bắt đầu 2026-11-20T10:00:00+07:00 tại room-01
      // Thử tạo một suất khác tại room-01 lúc 10:30 (trùng)
      const conflictPayload = {
        movieId: '22222222-2222-4222-8222-222222222222',
        cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
        roomId: 'room-01',
        startsAt: '2026-11-20T10:30:00+07:00',
        cleaningBufferMinutes: 15,
      };

      await expect(createShowtime(conflictPayload)).rejects.toThrow();
    });

    it('updates showtime status (draft -> on_sale -> started -> completed)', async () => {
      const updated = await updateShowtimeStatus('showtime-001', 'started');
      expect(updated.status).toBe('started');
    });

    it('updates showtime prices array', async () => {
      const newPrices = [
        { seatType: 'standard', amountVnd: 100000 },
        { seatType: 'vip', amountVnd: 130000 },
        { seatType: 'couple', amountVnd: 240000 },
      ];
      const updated = await updateShowtimePrices('showtime-001', newPrices);
      expect(updated.prices).toEqual(newPrices);
    });

    it('fetches cinema rooms by cinemaId', async () => {
      const rooms = await getRooms('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');
      expect(Array.isArray(rooms)).toBe(true);
      expect(rooms.length).toBeGreaterThanOrEqual(2);
      expect(rooms[0].cinemaId).toBe('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');
    });

    it('fetches revenue report with summary and breakdown', async () => {
      const report = await getRevenueReport();
      expect(report.summary).toBeDefined();
      expect(report.summary.totalRevenueVnd).toBeGreaterThan(0);
      expect(report.summary.ticketsSold).toBeGreaterThan(0);
      expect(Array.isArray(report.byMovie)).toBe(true);
      expect(Array.isArray(report.byCinema)).toBe(true);
    });

    it('fetches occupancy report with summary and showtime list', async () => {
      const report = await getOccupancyReport();
      expect(report.summary).toBeDefined();
      expect(report.summary.occupancyRatePercent).toBeGreaterThan(0);
      expect(Array.isArray(report.showtimes)).toBe(true);
      expect(report.showtimes[0].occupancyRatePercent).toBeDefined();
    });

    it('derives manager cinema scope dynamically from JWT access token (no hardcoded cinemaId)', () => {
      setAdminAccessToken(null);
      expect(getCurrentUserFromToken()).toBeNull();

      const payload = globalThis.btoa(JSON.stringify({
        userId: 'mgr-1',
        role: 'manager',
        cinemaId: '99999999-9999-4999-8999-999999999999',
      })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      setAdminAccessToken(`eyJhbGciOiJIUzI1NiJ9.${payload}.sig`);

      const user = getCurrentUserFromToken();
      expect(user).toEqual({
        userId: 'mgr-1',
        role: 'manager',
        cinemaId: '99999999-9999-4999-8999-999999999999',
      });
      setAdminAccessToken(null);
    });
  });

  describe('Admin Component Renders', () => {
    it('renders AdminMoviesPage with data table, header and buttons', () => {
      const html = renderWithProviders(<AdminMoviesPage />);
      expect(html).toContain('Quản Lý Danh Mục Phim');
      expect(html).toContain('+ Thêm Phim Mới');
      expect(html).toContain('Tất Cả');
      expect(html).toContain('Đang Chiếu');
      expect(html).toContain('admin-movies-page');
    });

    it('renders AdminShowtimesPage with showtimes table and create button', () => {
      const html = renderWithProviders(<AdminShowtimesPage />);
      expect(html).toContain('Quản Lý Lịch Chiếu Suất');
      expect(html).toContain('+ Tạo Suất Chiếu Mới');
      expect(html).toContain('Cụm rạp');
      expect(html).toContain('Trạng thái vận hành');
      expect(html).toContain('admin-showtimes-page');
    });

    it('renders AdminPricesPage with price matrix reference and prices table', () => {
      const html = renderWithProviders(<AdminPricesPage />);
      expect(html).toContain('Quản Lý Bảng Giá Vé Theo Loại Ghế');
      expect(html).toContain('Ma Trận Giá Vé Tiêu Chuẩn Tham Khảo');
      expect(html).toContain('Định Dạng 2D Tiêu Chuẩn');
      expect(html).toContain('90.000');
      expect(html).toContain('admin-prices-page');
    });

    it('renders AdminReportsPage with 4 KPI cards and tab navigation', () => {
      const html = renderWithProviders(<AdminReportsPage />);
      expect(html).toContain('Báo Cáo Thống Kê');
      expect(html).toContain('Tổng Doanh Thu');
      expect(html).toContain('Số Vé Đã Bán');
      expect(html).toContain('Đơn Hàng Thành Công');
      expect(html).toContain('Tỷ Lệ Lấp Đầy Ghế');
      expect(html).toContain('admin-reports-page');
    });
  });

  describe('Router Admin Integration', () => {
    it('maps all 4 Role B administration routes under /admin with route-based lazy loading', () => {
      const adminRoute = routes.find((r) => r.path === '/admin');
      expect(adminRoute).toBeDefined();
      expect(adminRoute.element.type).toBe(ProtectedRoute);
      expect(adminRoute.element.props.roles).toEqual(['admin', 'manager', 'staff']);
      expect(adminRoute.element.props.children.type).toBe(Suspense);

      for (const path of ['movies', 'combos', 'showtimes', 'prices', 'reports', 'bookings']) {
        const route = adminRoute.children.find((c) => c.path === path);
        expect(route).toBeDefined();
        expect(route.element.type).toBe(ProtectedRoute);
        expect(route.element.props.roles).toEqual(
          path === 'movies' || path === 'combos' ? ['admin'] : ['admin', 'manager'],
        );
        expect(route.element.props.children.type).toBe(Suspense);
        expect(route.element.props.children.props.children.type.$$typeof).toBe(Symbol.for('react.lazy'));
      }
    });

    it('keeps lazy-loaded D-06 ticket routes under PublicLayout', () => {
      const publicRoute = routes.find((r) => !r.path);
      expect(publicRoute.element.type).toBe(PublicLayout);
      for (const path of ['/tickets', '/tickets/detail']) {
        const route = publicRoute.children.find((c) => c.path === path);
        expect(route).toBeDefined();
        expect(route.element.type).toBe(Suspense);
        expect(route.element.props.children.type.$$typeof).toBe(Symbol.for('react.lazy'));
      }
    });

    it('renders accessible labels and focus rings on admin filter controls', () => {
      const showtimesHtml = renderWithProviders(<AdminShowtimesPage />);
      expect(showtimesHtml).toContain('for="showtime-filter-cinema"');
      expect(showtimesHtml).toContain('id="showtime-filter-cinema"');
      expect(showtimesHtml).toContain('focus:ring-2');

      const reportsHtml = renderWithProviders(<AdminReportsPage />);
      expect(reportsHtml).toContain('for="report-filter-cinema"');
      expect(reportsHtml).toContain('role="tablist"');
      expect(reportsHtml).toContain('aria-selected="true"');
    });

    it('renders accessible DialogDescription and dvh sizing on all 4 Role B admin modals without Radix warnings', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const user = userEvent.setup();

      renderDomWithProviders(<AdminMoviesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Thêm Phim Mới' }));
      const movieDialog = screen.getByRole('dialog', {
        name: 'Thêm Phim Mới Vào Danh Mục',
        description: /Điền thông tin chi tiết để thêm hoặc cập nhật phim/i,
      });
      expect(movieDialog.className).not.toContain('max-h-[90vh]');
      expect(movieDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
      await user.keyboard('{Escape}');

      const deleteButtons = await screen.findAllByRole('button', { name: 'Xóa' });
      await user.click(deleteButtons[0]);
      screen.getByRole('dialog', {
        name: 'Xác nhận xóa phim?',
        description: /Hành động này sẽ gỡ bỏ bộ phim khỏi danh mục hệ thống/i,
      });
      await user.keyboard('{Escape}');
      cleanup();

      renderDomWithProviders(<AdminShowtimesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Tạo Suất Chiếu Mới' }));
      const showtimeDialog = screen.getByRole('dialog', {
        name: 'Tạo Lịch Chiếu Mới & Thiết Lập Bảng Giá',
        description: /Chọn phim, phòng chiếu, khung giờ/i,
      });
      expect(showtimeDialog.className).not.toContain('max-h-[90vh]');
      expect(showtimeDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
      await user.keyboard('{Escape}');
      cleanup();

      renderDomWithProviders(<AdminPricesPage />);
      const priceButtons = await screen.findAllByRole('button', { name: /Điều Chỉnh Giá/i });
      await user.click(priceButtons[0]);
      screen.getByRole('dialog', {
        name: 'Điều Chỉnh Bảng Giá Vé Suất Chiếu',
        description: /Cập nhật đơn giá VND cho ghế Thường, VIP và Ghế Đôi/i,
      });

      const descriptionWarnings = warnSpy.mock.calls.filter(([msg]) =>
        String(msg).includes('Description') || String(msg).includes('aria-describedby')
      );
      expect(descriptionWarnings).toHaveLength(0);
    });

    it('renders inline validation errors on AdminMoviesPage releaseDate and AdminShowtimesPage invalid inputs without crashing', async () => {
      const user = userEvent.setup();

      renderDomWithProviders(<AdminMoviesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Thêm Phim Mới' }));
      const releaseInput = screen.getByLabelText(/Ngày khởi chiếu/i);
      await user.clear(releaseInput);
      await user.click(screen.getByRole('button', { name: 'Lưu Phim' }));
      expect(releaseInput.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByText('Vui lòng chọn ngày khởi chiếu')).toBeTruthy();
      cleanup();

      renderDomWithProviders(<AdminShowtimesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Tạo Suất Chiếu Mới' }));
      const startsAtInput = screen.getByLabelText(/Giờ bắt đầu chiếu/i);
      await user.clear(startsAtInput);
      await user.click(screen.getByRole('button', { name: 'Lưu Suất Chiếu' }));
      expect(startsAtInput.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByText('Vui lòng nhập giờ bắt đầu chiếu hợp lệ')).toBeTruthy();
    });

    it('submits showtime startsAt as Asia/Ho_Chi_Minh (UTC+7) ISO even when browser timezone is UTC', async () => {
      vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(0);
      const cinemaId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
      let postedBody = null;
      vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
        const target = String(url);
        if (target.endsWith('/showtimes') && init.method === 'POST') {
          postedBody = JSON.parse(init.body);
          return {
            ok: true,
            json: async () => ({
              data: { id: 'st-created', ...postedBody, status: 'draft' },
            }),
          };
        }
        if (target.includes('/movies')) {
          return { ok: true, json: async () => ({ data: [{ id: 'mov-1', title: 'Mai', durationMinutes: 131, format: '2D' }] }) };
        }
        if (target.includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: [{ id: cinemaId, name: 'CGV Vincom Đồng Khởi' }] }) };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const user = userEvent.setup();
      renderDomWithProviders(<AdminShowtimesPage />);
      await screen.findByRole('option', { name: 'CGV Vincom Đồng Khởi' });
      await user.click(screen.getByRole('button', { name: '+ Tạo Suất Chiếu Mới' }));
      await screen.findByRole('option', { name: /Phòng Cinema 01/i });
      const startsAtInput = screen.getByLabelText(/Giờ bắt đầu chiếu/i);
      await user.clear(startsAtInput);
      await user.type(startsAtInput, '2026-11-26T20:00');
      await user.click(screen.getByRole('button', { name: 'Lưu Suất Chiếu' }));

      await waitFor(() => expect(postedBody).toBeTruthy());
      expect(postedBody.startsAt).toBe('2026-11-26T13:00:00.000Z');
    });

    it('renders clean seat-type labels without markdown backticks on AdminPricesPage', () => {
      const pricesHtml = renderWithProviders(<AdminPricesPage />);
      expect(pricesHtml).toContain('Ghế Thường (standard)');
      expect(pricesHtml).toContain('Ghế VIP (vip)');
      expect(pricesHtml).toContain('Ghế Đôi (couple)');
      expect(pricesHtml).not.toContain('`standard`');
      expect(pricesHtml).not.toContain('`vip`');
      expect(pricesHtml).not.toContain('`couple`');
    });

    it('uses WCAG AA emerald-700 contrast for high occupancy rate on AdminReportsPage', async () => {
      const user = userEvent.setup();
      renderDomWithProviders(<AdminReportsPage />);
      await user.click(screen.getByRole('tab', { name: /Tỷ Lệ Lấp Đầy Theo Suất Chiếu/i }));
      const highRate = await screen.findByText('90.63%');
      expect(highRate.className).toContain('text-emerald-700');
      expect(highRate.className).not.toContain('text-emerald-600');
    });

    it('uses WCAG AA rose-600 contrast for required indicators in AdminMoviesPage dialog', async () => {
      const user = userEvent.setup();
      renderDomWithProviders(<AdminMoviesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Thêm Phim Mới' }));
      const movieDialog = screen.getByRole('dialog');
      const requiredMarks = movieDialog.querySelectorAll('label span.text-rose-600');
      expect(requiredMarks.length).toBe(3);
      expect(movieDialog.querySelectorAll('.text-rose-500').length).toBe(0);
    });

    it('uses WCAG AA rose-600 contrast for required indicators in AdminShowtimesPage dialog', async () => {
      const user = userEvent.setup();
      renderDomWithProviders(<AdminShowtimesPage />);
      await user.click(await screen.findByRole('button', { name: '+ Tạo Suất Chiếu Mới' }));
      const showtimeDialog = screen.getByRole('dialog');
      const requiredMarks = showtimeDialog.querySelectorAll('label span.text-rose-600');
      expect(requiredMarks.length).toBe(4);
      expect(showtimeDialog.querySelectorAll('.text-rose-500').length).toBe(0);
    });

    it('renders Recharts revenue and occupancy chart containers on AdminReportsPage', async () => {
      const user = userEvent.setup();
      renderDomWithProviders(<AdminReportsPage />);
      expect(await screen.findByTestId('revenue-movie-chart')).toBeTruthy();
      expect(screen.getByTestId('revenue-date-chart')).toBeTruthy();
      await user.click(screen.getByRole('tab', { name: /Tỷ Lệ Lấp Đầy Theo Suất Chiếu/i }));
      expect(await screen.findByTestId('occupancy-cinema-chart')).toBeTruthy();
    });

    it('closes AdminMoviesPage delete modal and shows alert on 409 RESOURCE_IN_USE and displays pagination total', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
        const method = (init.method || 'GET').toUpperCase();
        if (String(url).includes('/movies/') && method === 'DELETE') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              error: { code: 'RESOURCE_IN_USE', message: 'Phim đã có suất chiếu, không thể xóa.' },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: [{
              id: '11111111-1111-4111-8111-111111111111',
              title: 'Mai',
              durationMinutes: 131,
              status: 'now_showing',
              format: '2D',
              rating: 'T18',
            }],
            pagination: { page: 1, limit: 50, total: 42, totalPages: 1 },
          }),
        };
      }));

      const user = userEvent.setup();
      renderDomWithProviders(<AdminMoviesPage />);
      expect(await screen.findByText('42')).toBeTruthy();

      await user.click(screen.getByRole('button', { name: 'Xóa' }));
      const confirmDialog = await screen.findByRole('dialog');
      await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa Phim' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Phim đã có suất chiếu, không thể xóa.');
    });

    it('renders and saves 0 VND seat prices on AdminPricesPage and renders 0 VND cleanly on AdminShowtimesPage', async () => {
      const postedPrices = [];
      vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
        const target = String(url);
        const method = (init.method || 'GET').toUpperCase();
        if (target.endsWith('/prices') && method === 'POST') {
          const body = JSON.parse(init.body);
          postedPrices.push(body);
          return { ok: true, json: async () => ({ data: body }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: target.includes('status=draft') ? [{
              id: 'st-free',
              movieTitle: 'Suất Chiếu Miễn Phí',
              cinemaName: 'CGV Vincom',
              roomName: 'Phòng 1',
              startsAt: '2026-12-20T12:00:00.000Z',
              endsAt: '2026-12-20T14:00:00.000Z',
              status: 'draft',
              prices: [
                { seatType: 'standard', amountVnd: 0 },
                { seatType: 'vip', amountVnd: 0 },
                { seatType: 'couple', amountVnd: 0 },
              ],
            }] : [],
          }),
        };
      }));

      const user = userEvent.setup();
      renderDomWithProviders(<AdminPricesPage />);
      const row = (await screen.findByText('Suất Chiếu Miễn Phí')).closest('tr');
      expect(within(row).getAllByText(/^0\s*₫$/)).toHaveLength(3);

      await user.click(within(row).getByRole('button', { name: /Điều Chỉnh Giá/i }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /Lưu Thay Đổi/i }));
      await waitFor(() => expect(postedPrices).toHaveLength(3));
      expect(postedPrices.every((p) => p.amountVnd === 0)).toBe(true);

      cleanup();
      renderDomWithProviders(<AdminShowtimesPage />);
      const showtimeRow = (await screen.findByText('Suất Chiếu Miễn Phí')).closest('tr');
      expect(showtimeRow.textContent).not.toContain('NaN');
      expect(showtimeRow.textContent).toMatch(/0\s*₫/);
    });

    it('recovers via Thử lại retry button after API failure on AdminMoviesPage, AdminShowtimesPage, and AdminPricesPage', async () => {
      const user = userEvent.setup();

      // 1. AdminMoviesPage
      const getMoviesMock = vi.fn()
        .mockRejectedValueOnce(new Error('Movies API tạm thời gián đoạn'))
        .mockResolvedValueOnce({
          data: [{
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Phim Khôi Phục Thành Công',
            durationMinutes: 120,
            status: 'now_showing',
            format: '2D',
            rating: 'P',
          }],
          pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
        });
      apiOverrides.getMovies = getMoviesMock;

      renderDomWithProviders(<AdminMoviesPage />);
      const moviesAlert = await screen.findByRole('alert');
      expect(moviesAlert.textContent).toContain('Movies API tạm thời gián đoạn');
      await user.click(within(moviesAlert).getByRole('button', { name: 'Thử lại' }));
      expect(await screen.findByText('Phim Khôi Phục Thành Công')).toBeTruthy();
      expect(getMoviesMock).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).toBeNull();

      // 2. AdminShowtimesPage
      cleanup();
      apiOverrides.getMovies = null;
      const recoveredShowtime = {
        id: 'st-recovered',
        movieTitle: 'Suất Chiếu Khôi Phục',
        cinemaName: 'CGV Vincom',
        roomName: 'Phòng 1',
        startsAt: '2026-12-20T12:00:00.000Z',
        endsAt: '2026-12-20T14:00:00.000Z',
        status: 'on_sale',
        prices: [
          { seatType: 'standard', amountVnd: 90000 },
          { seatType: 'vip', amountVnd: 120000 },
          { seatType: 'couple', amountVnd: 220000 },
        ],
      };
      const getShowtimesForShowtimesPage = vi.fn()
        .mockRejectedValueOnce(new Error('Showtimes API tạm thời gián đoạn'))
        .mockResolvedValueOnce([recoveredShowtime]);
      apiOverrides.getAdminShowtimes = getShowtimesForShowtimesPage;

      renderDomWithProviders(<AdminShowtimesPage />);
      const showtimesAlert = await screen.findByRole('alert');
      expect(showtimesAlert.textContent).toContain('Showtimes API tạm thời gián đoạn');
      await user.click(within(showtimesAlert).getByRole('button', { name: 'Thử lại' }));
      expect(await screen.findByText('Suất Chiếu Khôi Phục')).toBeTruthy();
      expect(getShowtimesForShowtimesPage).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).toBeNull();

      // 3. AdminPricesPage
      cleanup();
      const getShowtimesForPricesPage = vi.fn()
        .mockRejectedValueOnce(new Error('Prices API tạm thời gián đoạn'))
        .mockResolvedValueOnce([recoveredShowtime]);
      apiOverrides.getAdminShowtimes = getShowtimesForPricesPage;

      renderDomWithProviders(<AdminPricesPage />);
      const pricesAlert = await screen.findByRole('alert');
      expect(pricesAlert.textContent).toContain('Prices API tạm thời gián đoạn');
      await user.click(within(pricesAlert).getByRole('button', { name: 'Thử lại' }));
      expect(await screen.findByText('Suất Chiếu Khôi Phục')).toBeTruthy();
      expect(getShowtimesForPricesPage).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('rejects empty price inputs on AdminPricesPage and AdminShowtimesPage without calling API or saving 0 VND', async () => {
      const fetchMock = vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/movies')) {
          return { ok: true, json: async () => ({ data: [{ id: 'mov-1', title: 'Mai', durationMinutes: 131, format: '2D' }] }) };
        }
        if (target.includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: [{ id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'CGV Vincom' }] }) };
        }
        if (target.includes('/rooms')) {
          return { ok: true, json: async () => ({ data: [{ id: 'room-01', name: 'Phòng 1', cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa' }] }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: target.includes('status=on_sale') ? [{
              id: 'st-price-check',
              movieTitle: 'Phim Kiểm Tra Giá Trống',
              cinemaName: 'CGV Vincom',
              roomName: 'Phòng 1',
              startsAt: '2026-12-20T12:00:00.000Z',
              endsAt: '2026-12-20T14:00:00.000Z',
              status: 'on_sale',
              prices: [
                { seatType: 'standard', amountVnd: 90000 },
                { seatType: 'vip', amountVnd: 120000 },
                { seatType: 'couple', amountVnd: 220000 },
              ],
            }] : [],
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);

      const user = userEvent.setup();
      renderDomWithProviders(<AdminPricesPage />);
      const row = (await screen.findByText('Phim Kiểm Tra Giá Trống')).closest('tr');
      await user.click(within(row).getByRole('button', { name: /Điều Chỉnh Giá/i }));
      const priceDialog = await screen.findByRole('dialog');

      const stdInput = within(priceDialog).getByLabelText(/Giá Ghế Thường/i);
      await user.clear(stdInput);
      expect(stdInput.value).toBe('');
      await user.click(within(priceDialog).getByRole('button', { name: /Lưu Thay Đổi/i }));

      const emptyAlert = await within(priceDialog).findByRole('alert');
      expect(emptyAlert.textContent).toContain('số nguyên lớn hơn hoặc bằng 0 VND');
      expect(fetchMock.mock.calls.some(([u, init]) => String(u).endsWith('/prices') && (init?.method || 'GET') === 'POST')).toBe(false);

      // Verify numeric comparison (100000 > 20000 even though "20000" > "100000" lexicographically)
      await user.type(stdInput, '100000');
      const vipInput = within(priceDialog).getByLabelText(/Giá Ghế VIP/i);
      await user.clear(vipInput);
      await user.type(vipInput, '20000');
      await user.click(within(priceDialog).getByRole('button', { name: /Lưu Thay Đổi/i }));
      expect((await within(priceDialog).findByRole('alert')).textContent).toContain('Giá ghế VIP phải lớn hơn hoặc bằng giá ghế thường');
      expect(fetchMock.mock.calls.some(([u, init]) => String(u).endsWith('/prices') && (init?.method || 'GET') === 'POST')).toBe(false);

      // Also reject empty price input on AdminShowtimesPage create modal
      cleanup();
      renderDomWithProviders(<AdminShowtimesPage />);
      await screen.findByRole('option', { name: 'CGV Vincom' });
      await user.click(screen.getByRole('button', { name: '+ Tạo Suất Chiếu Mới' }));
      const showtimeDialog = await screen.findByRole('dialog');
      await screen.findByRole('option', { name: /Phòng Cinema 01/i });
      const showtimeStdInput = within(showtimeDialog).getByLabelText('Ghế Standard');
      await user.clear(showtimeStdInput);
      expect(showtimeStdInput.value).toBe('');
      await user.click(within(showtimeDialog).getByRole('button', { name: 'Lưu Suất Chiếu' }));

      expect(showtimeStdInput.getAttribute('aria-invalid')).toBe('true');
      expect(within(showtimeDialog).getByText(/số nguyên lớn hơn hoặc bằng 0 VND/i)).toBeTruthy();
      expect(fetchMock.mock.calls.some(([u, init]) => String(u).endsWith('/showtimes') && (init?.method || 'GET') === 'POST')).toBe(false);
    });
  });
});
