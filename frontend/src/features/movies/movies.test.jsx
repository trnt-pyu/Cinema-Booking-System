// @vitest-environment jsdom
import { Suspense } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from '../../app/AppProviders.jsx';
import { PublicLayout } from '../../layouts/PublicLayout.jsx';
import { MovieDetailPage } from './MovieDetailPage.jsx';
import { MovieListPage } from './MovieListPage.jsx';
import {
  getMovies,
  searchMovies,
  getMovieById,
  getShowtimes,
  getCinemas,
  getCinemaById,
  FALLBACK_MOVIES,
  FALLBACK_CINEMAS,
} from './movie.api.js';
import { AgeRatingBadge, FormatBadge, MovieStatusBadge } from './MovieBadges.jsx';
import { MovieCard } from './MovieCard.jsx';
import { MovieFilters } from './MovieFilters.jsx';
import { MovieSearchBar } from './MovieSearchBar.jsx';
import { routes } from '../../app/router.jsx';

function renderWithProviders(ui) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return renderToStaticMarkup(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppProviders>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Movie Catalog & API Client (Issue B-06 / B-04)', () => {
  describe('movie.api.js Client & Fallback Safety', () => {
    it('returns movies with pagination metadata', async () => {
      const res = await getMovies();
      expect(res).toBeDefined();
      expect(Array.isArray(res.data)).toBe(true);
      expect(res.data.length).toBeGreaterThan(0);
      expect(res.pagination).toBeDefined();
      expect(res.pagination.page).toBe(1);
      expect(res.pagination.total).toBeGreaterThan(0);
      expect(res.pagination.totalPages).toBeGreaterThanOrEqual(1);
    });

    it('filters movies by status (now_showing vs coming_soon)', async () => {
      const nowShowingRes = await getMovies({ status: 'now_showing' });
      expect(nowShowingRes.data.length).toBeGreaterThan(0);
      expect(nowShowingRes.data.every((m) => m.status === 'now_showing')).toBe(true);

      const comingSoonRes = await getMovies({ status: 'coming_soon' });
      expect(comingSoonRes.data.length).toBeGreaterThan(0);
      expect(comingSoonRes.data.every((m) => m.status === 'coming_soon')).toBe(true);
    });

    it('filters movies by genre', async () => {
      const genreRes = await getMovies({ genre: 'Hoạt hình' });
      expect(genreRes.data.length).toBeGreaterThan(0);
      expect(genreRes.data.some((m) => m.title.includes('Kung Fu Panda'))).toBe(true);
    });

    it('searches movies for autocomplete with limit', async () => {
      const searchRes = await searchMovies('Mai', 5);
      expect(Array.isArray(searchRes.data)).toBe(true);
      expect(searchRes.data.length).toBeGreaterThan(0);
      expect(searchRes.data[0].title).toBe('Mai');
      expect(searchRes.data[0].rating).toBe('T18');
      expect(searchRes.data[0].format).toBe('2D');
    });

    it('returns empty array when search query is blank', async () => {
      const emptyRes = await searchMovies('   ', 5);
      expect(emptyRes.data).toEqual([]);
    });

    it('fetches movie details by id', async () => {
      const movie = await getMovieById('11111111-1111-4111-8111-111111111111');
      expect(movie).toBeDefined();
      expect(movie.title).toBe('Mai');
      expect(movie.director).toBe('Trấn Thành');
      expect(movie.durationMinutes).toBe(131);
    });

    it('fetches showtimes for a movie with prices', async () => {
      const res = await getShowtimes({ movieId: '11111111-1111-4111-8111-111111111111' });
      expect(Array.isArray(res.data)).toBe(true);
      expect(res.data.length).toBeGreaterThan(0);
      const st = res.data[0];
      expect(st.startsAt).toBeDefined();
      expect(st.endsAt).toBeDefined();
      expect(Array.isArray(st.prices)).toBe(true);
      expect(st.prices.length).toBeGreaterThan(0);
    });

    it('paginates through >100 public showtimes and deduplicates by id', async () => {
      const makeShowtime = (n) => ({
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        movieId: '11111111-1111-4111-8111-111111111111',
      });
      const page1 = Array.from({ length: 100 }, (_, i) => makeShowtime(i + 1));
      const page2 = [makeShowtime(100), ...Array.from({ length: 5 }, (_, i) => makeShowtime(101 + i))];
      const fetchMock = vi.fn().mockImplementation(async (url) => {
        const parsed = new URL(String(url), 'http://localhost');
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
      try {
        const res = await getShowtimes({ movieId: '11111111-1111-4111-8111-111111111111' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(res.data).toHaveLength(105);
        expect(new Set(res.data.map((s) => s.id)).size).toBe(105);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('throws PAGINATION_LIMIT_EXCEEDED instead of silently truncating when showtimes exceed 20 pages (>2000 records)', async () => {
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
        await expect(getShowtimes({ movieId: '11111111-1111-4111-8111-111111111111' })).rejects.toMatchObject({
          code: 'PAGINATION_LIMIT_EXCEEDED',
        });
        expect(fetchMock).toHaveBeenCalledTimes(20);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('fetches cinema list for filtering', async () => {
      const cinemas = await getCinemas();
      expect(Array.isArray(cinemas)).toBe(true);
      expect(cinemas.length).toBeGreaterThanOrEqual(3);
      expect(cinemas[0].name).toContain('CGV');
    });

    it('paginates through all pages when fetching cinemas and deduplicates by id', async () => {
      const makeCinema = (n) => ({
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        name: `Rạp số ${String(n).padStart(2, '0')}`,
        address: `Địa chỉ ${n}`,
      });
      const page1 = Array.from({ length: 50 }, (_, i) => makeCinema(i + 1));
      const page2 = [makeCinema(50), ...Array.from({ length: 15 }, (_, i) => makeCinema(51 + i))];

      const fetchMock = vi.fn(async (url) => {
        const target = String(url);
        expect(target).toContain('limit=50');
        if (target.includes('page=2')) {
          return {
            ok: true,
            json: async () => ({
              data: page2,
              pagination: { page: 2, limit: 50, total: 65, totalPages: 2 },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: page1,
            pagination: { page: 1, limit: 50, total: 65, totalPages: 2 },
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);

      const cinemas = await getCinemas();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(cinemas).toHaveLength(65);
      expect(cinemas[0].name).toBe('Rạp số 01');
      expect(cinemas[64].name).toBe('Rạp số 65');
    });

    it('stops after first page when response has no pagination metadata', async () => {
      const fetchMock = vi.fn(async () => ({
        ok: true,
        json: async () => ({ data: FALLBACK_CINEMAS }),
      }));
      vi.stubGlobal('fetch', fetchMock);

      const cinemas = await getCinemas();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(cinemas).toHaveLength(FALLBACK_CINEMAS.length);
    });

    it('throws instead of returning FALLBACK_CINEMAS when USE_MOCK is false and API fails', async () => {
      vi.stubEnv('MODE', 'production');
      vi.stubEnv('VITE_DEMO_FALLBACK', 'false');
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));

      await expect(getCinemas()).rejects.toThrow(/500/);
    });

    it('fetches single cinema by id and returns null on 404', async () => {
      const targetId = '00000000-0000-4000-8000-000000000014';
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (String(url).endsWith(`/cinemas/${targetId}`)) {
          return {
            ok: true,
            json: async () => ({ data: { id: targetId, name: 'Rạp Thứ 14', address: 'TP.HCM' } }),
          };
        }
        return { ok: false, status: 404 };
      }));

      const found = await getCinemaById(targetId);
      expect(found).toEqual({ id: targetId, name: 'Rạp Thứ 14', address: 'TP.HCM' });

      const missing = await getCinemaById('00000000-0000-4000-8000-000000000099');
      expect(missing).toBeNull();
    });

    it('throws from getCinemaById on 500 or network error when mock mode is disabled', async () => {
      vi.stubEnv('MODE', 'production');
      vi.stubEnv('VITE_DEMO_FALLBACK', 'false');
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));

      await expect(getCinemaById('00000000-0000-4000-8000-000000000014')).rejects.toThrow(/500/);

      vi.stubGlobal('fetch', vi.fn(async () => {
        throw new Error('Network down');
      }));

      await expect(getCinemaById('00000000-0000-4000-8000-000000000014')).rejects.toThrow(/Network down/);
    });
  });

  describe('MovieBadges Component', () => {
    it('renders AgeRatingBadge with correct label and colors', () => {
      const htmlP = renderToStaticMarkup(<AgeRatingBadge rating="P" />);
      expect(htmlP).toContain('P');
      expect(htmlP).toContain('bg-emerald-700');

      const htmlT18 = renderToStaticMarkup(<AgeRatingBadge rating="T18" />);
      expect(htmlT18).toContain('T18');
      expect(htmlT18).toContain('bg-rose-700');

      const htmlT16 = renderToStaticMarkup(<AgeRatingBadge rating="T16" />);
      expect(htmlT16).toContain('T16');
      expect(htmlT16).toContain('bg-orange-700');
    });

    it('renders FormatBadge with 2D, 3D, and IMAX styles', () => {
      const html2D = renderToStaticMarkup(<FormatBadge format="2D" />);
      expect(html2D).toContain('2D');

      const html3D = renderToStaticMarkup(<FormatBadge format="3D" />);
      expect(html3D).toContain('3D');

      const htmlImax = renderToStaticMarkup(<FormatBadge format="IMAX" />);
      expect(htmlImax).toContain('IMAX');
    });

    it('renders MovieStatusBadge for now_showing and coming_soon', () => {
      const htmlNow = renderToStaticMarkup(<MovieStatusBadge status="now_showing" />);
      expect(htmlNow).toContain('Đang chiếu');

      const htmlSoon = renderToStaticMarkup(<MovieStatusBadge status="coming_soon" />);
      expect(htmlSoon).toContain('Sắp chiếu');
    });
  });

  describe('MovieCard Component', () => {
    it('renders complete movie information, poster, and action buttons', () => {
      const sampleMovie = FALLBACK_MOVIES[0];
      const html = renderWithProviders(<MovieCard movie={sampleMovie} />);

      expect(html).toContain('Mai');
      expect(html).toContain('131 phút');
      expect(html).toContain('T18');
      expect(html).toContain('2D');
      expect(html).toContain('Đặt Vé');
      expect(html).toContain(`/movies/${sampleMovie.id}`);
    });
  });

  describe('MovieFilters Component', () => {
    it('renders status tabs, genre dropdown, format dropdown, and cinema options', () => {
      const filters = { status: 'now_showing', genre: '', format: '2D', cinemaId: '', date: '' };
      const html = renderToStaticMarkup(
        <MovieFilters
          filters={filters}
          onChange={() => { }}
          cinemas={FALLBACK_CINEMAS}
        />
      );

      expect(html).toContain('Tất Cả Phim');
      expect(html).toContain('Đang Chiếu');
      expect(html).toContain('Sắp Chiếu');
      expect(html).toContain('Thể loại');
      expect(html).toContain('Định dạng');
      expect(html).toContain('Cụm rạp');
      expect(html).toContain('Ngày chiếu');
      expect(html).toContain('Khung giờ');
      expect(html).toContain('Tất cả khung giờ');
      expect(html).toContain('CGV Vincom Đồng Khởi');
    });
  });

  describe('MovieSearchBar Component', () => {
    it('renders search input with combobox aria accessibility attributes', () => {
      const html = renderWithProviders(<MovieSearchBar placeholder="Tìm kiếm phim..." />);
      expect(html).toContain('Tìm kiếm phim...');
      expect(html).toContain('role="combobox"');
      expect(html).toContain('aria-label="Tìm kiếm phim"');
      expect(html).toContain('movie-search-bar');
    });
  });

  describe('Router Configuration', () => {
    it('contains lazy-loaded routes for /movies and /movies/:id under PublicLayout', () => {
      const publicRoute = routes[0];
      expect(publicRoute).toBeDefined();

      const movieRoute = publicRoute.children.find((c) => c.path === '/movies');
      expect(movieRoute).toBeDefined();
      expect(movieRoute.element.type).toBe(Suspense);

      const detailRoute = publicRoute.children.find((c) => c.path === '/movies/:id');
      expect(detailRoute).toBeDefined();
      expect(detailRoute.element.type).toBe(Suspense);
    });

    it('renders accessible skip-link, search aria-label, and explicit poster dimensions', () => {
      const layoutHtml = renderWithProviders(<PublicLayout />);
      expect(layoutHtml).toContain('href="#main-content"');
      expect(layoutHtml).toContain('aria-label="Tìm kiếm nhanh phim và rạp"');

      const cardHtml = renderWithProviders(<MovieCard movie={FALLBACK_MOVIES[0]} />);
      expect(cardHtml).toContain('width="300"');
      expect(cardHtml).toContain('height="450"');
      expect(cardHtml).toContain('loading="lazy"');
    });
  });

  describe('MovieListPage Cinema Filter (Issue #115)', () => {
    it('selects the 12th cinema from URL ?cinemaId= when backend returns 14 cinemas', async () => {
      const cinemas14 = Array.from({ length: 14 }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        name: `Rạp Chiếu ${String(i + 1).padStart(2, '0')}`,
        address: `Địa chỉ ${i + 1}`,
      }));
      const targetCinema = cinemas14[11];
      const movieRequests = [];

      vi.stubGlobal('fetch', vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/cinemas')) {
          const parsedUrl = new URL(target, 'http://localhost');
          const limit = Number(parsedUrl.searchParams.get('limit') || 10);
          const page = Number(parsedUrl.searchParams.get('page') || 1);
          const start = (page - 1) * limit;
          return {
            ok: true,
            json: async () => ({
              data: cinemas14.slice(start, start + limit),
              pagination: { page, limit, total: 14, totalPages: Math.ceil(14 / limit) },
            }),
          };
        }
        if (target.includes('/movies')) {
          movieRequests.push(target);
          return {
            ok: true,
            json: async () => ({
              data: [FALLBACK_MOVIES[0]],
              pagination: { page: 1, limit: 8, total: 1, totalPages: 1 },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={[`/movies?cinemaId=${targetCinema.id}`]}>
            <Routes>
              <Route path="/movies" element={<MovieListPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const cinemaSelect = await screen.findByLabelText('Cụm rạp');
      await screen.findByRole('option', { name: targetCinema.name });
      expect(cinemaSelect.value).toBe(targetCinema.id);
      expect(cinemaSelect.querySelectorAll('option')).toHaveLength(15);
      expect(movieRequests.some((u) => u.includes(`cinemaId=${targetCinema.id}`))).toBe(true);
    });

    it('falls back to "Tất cả rạp" without calling GET /cinemas/:id when URL cinemaId is invalid UUID or 404', async () => {
      const notFoundId = '00000000-0000-4000-8000-000000000404';
      const fetchMock = vi.fn(async (url) => {
        const target = String(url);
        if (target.endsWith(`/cinemas/${notFoundId}`)) {
          return { ok: false, status: 404 };
        }
        if (target.includes('/cinemas')) {
          return {
            ok: true,
            json: async () => ({
              data: FALLBACK_CINEMAS,
              pagination: { page: 1, limit: 50, total: 3, totalPages: 1 },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ data: [], pagination: { page: 1, limit: 8, total: 0, totalPages: 0 } }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);

      const qcInvalid = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={qcInvalid}>
          <MemoryRouter initialEntries={['/movies?cinemaId=not-a-uuid']}>
            <Routes>
              <Route path="/movies" element={<MovieListPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const selectInvalid = await screen.findByLabelText('Cụm rạp');
      await screen.findByRole('option', { name: FALLBACK_CINEMAS[0].name });
      expect(selectInvalid.value).toBe('');
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/cinemas/not-a-uuid'))).toBe(false);

      cleanup();

      const qcMissing = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={qcMissing}>
          <MemoryRouter initialEntries={[`/movies?cinemaId=${notFoundId}`]}>
            <Routes>
              <Route path="/movies" element={<MovieListPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const selectMissing = await screen.findByLabelText('Cụm rạp');
      await screen.findByRole('option', { name: FALLBACK_CINEMAS[0].name });
      expect(selectMissing.value).toBe('');
      expect(selectMissing.querySelectorAll('option')).toHaveLength(FALLBACK_CINEMAS.length + 1);
      expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith(`/cinemas/${notFoundId}`))).toBe(true);
    });

    it('fetches GET /cinemas/:id when URL cinemaId is missing from cached cinemas list', async () => {
      const missingCinema = {
        id: '00000000-0000-4000-8000-000000000099',
        name: 'Rạp Mới Tạo Ngoài Cache',
        address: 'Quận 7',
      };

      vi.stubGlobal('fetch', vi.fn(async (url) => {
        const target = String(url);
        if (target.endsWith(`/cinemas/${missingCinema.id}`)) {
          return { ok: true, json: async () => ({ data: missingCinema }) };
        }
        if (target.includes('/cinemas')) {
          return {
            ok: true,
            json: async () => ({
              data: FALLBACK_CINEMAS,
              pagination: { page: 1, limit: 50, total: 3, totalPages: 1 },
            }),
          };
        }
        if (target.includes('/movies')) {
          return {
            ok: true,
            json: async () => ({
              data: [],
              pagination: { page: 1, limit: 8, total: 0, totalPages: 0 },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={[`/movies?cinemaId=${missingCinema.id}`]}>
            <Routes>
              <Route path="/movies" element={<MovieListPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const cinemaSelect = await screen.findByLabelText('Cụm rạp');
      await screen.findByRole('option', { name: missingCinema.name });
      expect(cinemaSelect.value).toBe(missingCinema.id);
    });

    it('normalizes uppercase URL ?cinemaId= UUID without extra GET /cinemas/:id call', async () => {
      const lowercaseId = '00000000-0000-4000-8000-00000000000a';
      const uppercaseId = lowercaseId.toUpperCase();
      const targetCinema = { id: lowercaseId, name: 'Rạp Chữ Hoa', address: 'Quận 1' };
      const fetchMock = vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/cinemas?')) {
          return {
            ok: true,
            json: async () => ({
              data: [targetCinema],
              pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
            }),
          };
        }
        if (target.includes('/movies')) {
          return {
            ok: true,
            json: async () => ({ data: [], pagination: { page: 1, limit: 8, total: 0, totalPages: 0 } }),
          };
        }
        return { ok: false, status: 404 };
      });
      vi.stubGlobal('fetch', fetchMock);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={[`/movies?cinemaId=${uppercaseId}`]}>
            <Routes>
              <Route path="/movies" element={<MovieListPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const cinemaSelect = await screen.findByLabelText('Cụm rạp');
      await screen.findByRole('option', { name: targetCinema.name });
      expect(cinemaSelect.value).toBe(lowercaseId);
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes(`/cinemas/${uppercaseId}`))).toBe(false);
    });

    it('syncs Khung giờ (timeSlot) filter to URL ?timeSlot= and GET /api/v1/movies', async () => {
      const fetchMock = vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: FALLBACK_CINEMAS, pagination: { page: 1, limit: 50, total: FALLBACK_CINEMAS.length, totalPages: 1 } }) };
        }
        if (target.includes('/movies')) {
          return { ok: true, json: async () => ({ data: [FALLBACK_MOVIES[0]], pagination: { page: 1, limit: 8, total: 1, totalPages: 1 } }) };
        }
        return { ok: false, status: 404 };
      });
      vi.stubGlobal('fetch', fetchMock);

      function LocationProbe() {
        const location = useLocation();
        return <div data-testid="location-search">{location.search}</div>;
      }

      const user = userEvent.setup();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={['/movies']}>
            <Routes>
              <Route
                path="/movies"
                element={
                  <>
                    <MovieListPage />
                    <LocationProbe />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const timeSlotSelect = await screen.findByLabelText('Khung giờ');
      await user.selectOptions(timeSlotSelect, 'evening');

      expect(screen.getByTestId('location-search').textContent).toContain('timeSlot=evening');
      await screen.findByText(FALLBACK_MOVIES[0].title);
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/movies?') && String(u).includes('timeSlot=evening'))).toBe(true);
    });
  });

  describe('MovieDetailPage Component', () => {
    it('preserves close button right padding and accessible description on Trailer dialog with long title', async () => {
      const longTitle = 'Bộ Phim Điện Ảnh Có Tiêu Đề Rất Dài Để Kiểm Tra Xuống Dòng Không Đè Nút Đóng Trên Màn Hình Hẹp 360px';
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (String(url).includes('/movies/')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                ...FALLBACK_MOVIES[0],
                id: '11111111-1111-4111-8111-111111111111',
                title: longTitle,
                trailerUrl: 'https://www.youtube.com/watch?v=long_title_demo',
              },
            }),
          };
        }
        if (String(url).includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: FALLBACK_CINEMAS }) };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const user = userEvent.setup();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={['/movies/11111111-1111-4111-8111-111111111111']}>
            <Routes>
              <Route path="/movies/:id" element={<MovieDetailPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      await user.click(await screen.findByRole('button', { name: /Xem Trailer Chính Thức/i }));
      const dialog = screen.getByRole('dialog', {
        name: `Trailer: ${longTitle}`,
        description: 'Xem liên kết trailer chính thức của bộ phim.',
      });
      expect(dialog.className).toContain('p-4');
      expect(dialog.className).toContain('pr-12');
      const heading = screen.getByRole('heading', { name: `Trailer: ${longTitle}` });
      expect(heading.className).toContain('break-words');
    });

    it('uses WCAG AA emerald-700 contrast for showtime starting price on MovieDetailPage', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/movies/')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                ...FALLBACK_MOVIES[0],
                id: '11111111-1111-4111-8111-111111111111',
              },
            }),
          };
        }
        if (target.includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: FALLBACK_CINEMAS }) };
        }
        if (target.includes('/showtimes')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: 'st-contrast-1',
                  movieId: '11111111-1111-4111-8111-111111111111',
                  cinemaId: FALLBACK_CINEMAS[0].id,
                  cinemaName: FALLBACK_CINEMAS[0].name,
                  roomId: 'room-1',
                  roomName: 'Phòng Cinema 01',
                  startsAt: '2026-11-29T12:00:00.000Z',
                  endsAt: '2026-11-29T14:11:00.000Z',
                  status: 'on_sale',
                  prices: [
                    { seatType: 'standard', amountVnd: 95000 },
                    { seatType: 'vip', amountVnd: 125000 },
                  ],
                },
              ],
            }),
          };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={['/movies/11111111-1111-4111-8111-111111111111']}>
            <Routes>
              <Route path="/movies/:id" element={<MovieDetailPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      const priceLabels = await screen.findAllByText(/Từ /i);
      expect(priceLabels.length).toBeGreaterThan(0);
      expect(priceLabels[0].className).toContain('text-emerald-700');
      expect(priceLabels[0].className).not.toContain('text-emerald-600');
    });

    it('filters showtimes by Vietnam timeSlot (morning / afternoon / evening) on MovieDetailPage', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/movies/')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                ...FALLBACK_MOVIES[0],
                id: '11111111-1111-4111-8111-111111111111',
              },
            }),
          };
        }
        if (target.includes('/cinemas')) {
          return { ok: true, json: async () => ({ data: FALLBACK_CINEMAS }) };
        }
        if (target.includes('/showtimes')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: 'st-morning',
                  movieId: '11111111-1111-4111-8111-111111111111',
                  cinemaId: FALLBACK_CINEMAS[0].id,
                  cinemaName: FALLBACK_CINEMAS[0].name,
                  roomName: 'Phòng Sáng',
                  startsAt: '2027-01-10T02:30:00.000Z', // 09:30 +07:00
                  endsAt: '2027-01-10T04:30:00.000Z',
                  status: 'on_sale',
                  prices: [{ seatType: 'standard', amountVnd: 80000 }],
                },
                {
                  id: 'st-evening',
                  movieId: '11111111-1111-4111-8111-111111111111',
                  cinemaId: FALLBACK_CINEMAS[0].id,
                  cinemaName: FALLBACK_CINEMAS[0].name,
                  roomName: 'Phòng Tối',
                  startsAt: '2027-01-10T12:00:00.000Z', // 19:00 +07:00
                  endsAt: '2027-01-10T14:00:00.000Z',
                  status: 'on_sale',
                  prices: [{ seatType: 'standard', amountVnd: 100000 }],
                },
              ],
            }),
          };
        }
        return { ok: true, json: async () => ({ data: [] }) };
      }));

      const user = userEvent.setup();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <AppProviders queryClient={queryClient}>
          <MemoryRouter initialEntries={['/movies/11111111-1111-4111-8111-111111111111']}>
            <Routes>
              <Route path="/movies/:id" element={<MovieDetailPage />} />
            </Routes>
          </MemoryRouter>
        </AppProviders>
      );

      expect(await screen.findByTestId('showtime-slot-st-morning')).toBeTruthy();
      expect(screen.getByTestId('showtime-slot-st-evening')).toBeTruthy();

      await user.selectOptions(screen.getByLabelText('Khung giờ:'), 'evening');
      expect(screen.queryByTestId('showtime-slot-st-morning')).toBeNull();
      expect(screen.getByTestId('showtime-slot-st-evening')).toBeTruthy();
    });
  });
});

