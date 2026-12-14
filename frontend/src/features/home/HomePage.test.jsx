// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { HomePage } from './HomePage.jsx';
import { getMovies } from '../movies/movie.api.js';

vi.mock('../movies/movie.api.js', () => ({ getMovies: vi.fn(), searchMovies: vi.fn() }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('keeps the featured movie and its action in sync with the selected catalogue', async () => {
  getMovies.mockImplementation(async ({ status }) => ({
    data: [{ id: status === 'now_showing' ? 'mai' : 'kid', status,
      title: status === 'now_showing' ? 'Mai' : 'The Kid', format: '2D', durationMinutes: 90 }],
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><HomePage /></MemoryRouter>
    </QueryClientProvider>,
  );
  const link = await screen.findByRole('link', { name: 'Xem suất chiếu · Mai' });
  expect(link.getAttribute('href')).toBe('/movies/mai#showtimes');
  expect(screen.getByRole('combobox').closest('section').classList.contains('overflow-hidden')).toBe(false);
  fireEvent.click(screen.getByRole('tab', { name: /Sắp Chiếu/ }));
  const next = await screen.findByRole('link', { name: 'Xem thông tin · The Kid' });
  expect(next.getAttribute('href')).toBe('/movies/kid');
  expect(screen.queryByRole('link', { name: 'Xem suất chiếu · Mai' })).toBeNull();
});
