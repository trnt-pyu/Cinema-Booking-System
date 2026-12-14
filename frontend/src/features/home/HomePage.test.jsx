// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { HomePage } from './HomePage.jsx';
import { loadFeaturedMovie } from './home-featured.js';
import { getMovies, getMovieById, getShowtimes } from '../movies/movie.api.js';

vi.mock('../movies/movie.api.js', () => ({
  getMovies: vi.fn(), searchMovies: vi.fn(), getMovieById: vi.fn(), getShowtimes: vi.fn(),
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const dune = '33333333-3333-4333-8333-333333333333';
const avatar = '55555555-5555-4555-8555-555555555555';
const screening = (movieId, offset, status = 'on_sale') => ({
  movieId, status, startsAt: new Date(Date.now() + offset).toISOString(),
});
const movie = (id, title, status = 'now_showing') => ({ id, title, status, format: '2D', durationMinutes: 90 });

function renderHome() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><HomePage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

it('features a bookable editorial film without switching the hero with catalogue tabs', async () => {
  getMovies.mockImplementation(async ({ status }) => ({
    data: [status === 'now_showing' ? movie('mai', 'Mai') : movie('kid', 'The Kid', 'coming_soon')],
  }));
  getShowtimes.mockResolvedValue({ data: [screening('mai', 3_600_000), screening(dune, 7_200_000)] });
  getMovieById.mockResolvedValue(movie(dune, 'Dune: Part Two'));
  renderHome();
  const link = await screen.findByRole('link', { name: 'Xem suất chiếu · Dune: Part Two' });
  expect(link.getAttribute('href')).toBe(`/movies/${dune}#showtimes`);
  expect(screen.getByRole('combobox').closest('section').classList.contains('overflow-hidden')).toBe(false);
  fireEvent.click(screen.getByRole('tab', { name: /Sắp Chiếu/ }));
  expect(await screen.findByTestId('movie-card-kid')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Xem suất chiếu · Dune: Part Two' })).toBeTruthy();
});

it('skips expired, non-sale and no-longer-active screenings before falling back', async () => {
  getShowtimes.mockResolvedValue({ data: [
    screening(dune, -3_600_000), screening(dune, 3_600_000, 'draft'),
    screening(avatar, 3_600_000), screening('later', 7_200_000), screening('first', 3_600_000),
  ] });
  getMovieById.mockImplementation(async id => movie(id, id, id === avatar ? 'ended' : 'now_showing'));
  expect((await loadFeaturedMovie()).movie.id).toBe('first');
  expect(getMovieById.mock.calls.map(([id]) => id)).toEqual([avatar, 'first']);
});

it('does not fabricate a bookable hero when no future on-sale screening exists', async () => {
  getMovies.mockResolvedValue({ data: [movie('mai', 'Mai')] });
  getShowtimes.mockResolvedValue({ data: [screening('mai', -3_600_000)] });
  renderHome();
  expect(await screen.findByText('Chưa có phim nổi bật với suất chiếu đang mở bán.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Xem suất chiếu · Mai' })).toBeNull();
  expect(getMovieById).not.toHaveBeenCalled();
});

it('distinguishes a failed schedule request from an empty schedule', async () => {
  getMovies.mockResolvedValue({ data: [] });
  getShowtimes.mockRejectedValue(new Error('network'));
  renderHome();
  expect(await screen.findByText('Không thể tải phim nổi bật.')).toBeTruthy();
  expect(screen.queryByText('Chưa có phim nổi bật với suất chiếu đang mở bán.')).toBeNull();
});
