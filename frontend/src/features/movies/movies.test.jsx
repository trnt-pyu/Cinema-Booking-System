// @vitest-environment jsdom
import { Suspense } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from '../../app/AppProviders.jsx';
import { PublicLayout } from '../../layouts/PublicLayout.jsx';
import { MovieDetailPage } from './MovieDetailPage.jsx';
import {
  getMovies,
  searchMovies,
  getMovieById,
  getShowtimes,
  getCinemas,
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

    it('fetches cinema list for filtering', async () => {
      const cinemas = await getCinemas();
      expect(Array.isArray(cinemas)).toBe(true);
      expect(cinemas.length).toBeGreaterThanOrEqual(3);
      expect(cinemas[0].name).toContain('CGV');
    });

    it('fetches all cinema pages when backend paginates more than 10 cinemas', async () => {
      const fetchMock = vi.fn(async (url) => {
        const parsed = new URL(String(url), 'http://localhost');
        const page = Number(parsed.searchParams.get('page') || '1');
        if (page === 1) {
          return {
            ok: true,
            json: async () => ({
              data: Array.from({ length: 10 }, (_, idx) => ({ id: `c-${idx + 1}`, name: `Rạp ${idx + 1}` })),
              pagination: { page: 1, limit: 10, total: 11, totalPages: 2 },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: [{ id: 'c-11', name: 'Rạp Thứ 11' }],
            pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
          }),
        };
      });
      vi.stubGlobal('fetch', fetchMock);

      const cinemas = await getCinemas();
      expect(cinemas).toHaveLength(11);
      expect(cinemas.some((c) => c.id === 'c-11')).toBe(true);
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

