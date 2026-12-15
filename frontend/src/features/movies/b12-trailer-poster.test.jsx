// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from '../../app/AppProviders.jsx';
import { MoviePoster } from './MoviePoster.jsx';
import { MovieDetailPage, extractYouTubeEmbedUrl, isDemoShowcaseVideo } from './MovieDetailPage.jsx';
import { MovieCard } from './MovieCard.jsx';
import { AdminMoviesPage } from '../admin/AdminMoviesPage.jsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('B-12 self-authored posters & safe YouTube trailer embed', () => {
  it('ships all 24 valid 300x450 SVG poster files under frontend/public/posters', () => {
    for (let i = 1; i <= 24; i += 1) {
      const file = resolve(process.cwd(), `public/posters/b12-movie-${String(i).padStart(2, '0')}.svg`);
      expect(existsSync(file), file).toBe(true);
      const svg = readFileSync(file, 'utf8');
      expect(svg).toContain('viewBox="0 0 300 450"');
      expect(svg).not.toMatch(/<script|onload|onerror|javascript:/i);
      // Corner rating/format badges are overlaid by MovieCard/MovieDetailPage; SVGs must not duplicate them
      expect(svg).not.toMatch(/\by="26"/);
    }
  });

  it('extractYouTubeEmbedUrl accepts strict HTTPS YouTube URLs and rejects unsafe or demo URLs', () => {
    expect(extractYouTubeEmbedUrl('https://www.youtube.com/watch?v=YE7VzlLtp-4'))
      .toBe('https://www.youtube-nocookie.com/embed/YE7VzlLtp-4');
    expect(extractYouTubeEmbedUrl('https://youtu.be/YE7VzlLtp-4'))
      .toBe('https://www.youtube-nocookie.com/embed/YE7VzlLtp-4');
    expect(extractYouTubeEmbedUrl('https://www.youtube.com/watch?v=demo_mai')).toBeNull();
    expect(extractYouTubeEmbedUrl('javascript:alert(1)')).toBeNull();
    expect(extractYouTubeEmbedUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(extractYouTubeEmbedUrl('http://www.youtube.com/watch?v=YE7VzlLtp-4')).toBeNull();
    expect(extractYouTubeEmbedUrl('https://evil.example/watch?v=YE7VzlLtp-4')).toBeNull();
  });

  it('renders MoviePoster with lazy loading, 300x450 dimensions, alt text, and graceful fallback on load error', () => {
    render(<MoviePoster src="/posters/b12-movie-01.svg" title="Mai" />);
    const img = screen.getByRole('img', { name: 'Poster phim Mai' });
    expect(img.getAttribute('width')).toBe('300');
    expect(img.getAttribute('height')).toBe('450');
    expect(img.getAttribute('loading')).toBe('lazy');
    fireEvent.error(img);
    expect(screen.getByText('Mai')).toBeTruthy();
  });

  it('opens a coming-soon card trailer in one action and returns focus after Escape', async () => {
    const movie = {
      id: '22222222-2222-4222-8222-222222222222', title: 'Moana 2',
      trailerUrl: 'https://www.youtube.com/watch?v=hDZ7y8RP5HE', status: 'coming_soon',
    };
    vi.stubGlobal('fetch', vi.fn(async url => ({
      ok: true,
      json: async () => ({ data: String(url).includes('/movies/') ? movie : [] }),
    })));
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<MovieCard movie={movie} />} />
            <Route path="/movies/:id" element={<MovieDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );
    await user.click(screen.getByRole('link', { name: /xem trailer/i }));
    const frame = await screen.findByTitle('Trailer: Moana 2');
    expect(frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/hDZ7y8RP5HE');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /xem trailer/i })));
  });

  it('renders the matching trailer through youtube-nocookie and hides unrelated legacy demo videos', async () => {
    expect(isDemoShowcaseVideo('https://www.youtube.com/watch?v=YE7VzlLtp-4')).toBe(true);
    expect(isDemoShowcaseVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);

    const id = '11111111-1111-4111-8111-111111111111';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/movies/')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              id,
              title: 'Dune: Part Two',
              durationMinutes: 118,
              posterUrl: '/posters/b12-movie-06.svg',
              trailerUrl: 'https://www.youtube.com/watch?v=Way9Dexny3w',
              rating: 'K',
              format: '2D',
              status: 'now_showing',
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: [] }) };
    }));

    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={[`/movies/${id}`]}>
          <Routes><Route path="/movies/:id" element={<MovieDetailPage />} /></Routes>
        </MemoryRouter>
      </AppProviders>,
    );

    await user.click(await screen.findByRole('button', { name: /Xem trailer/i }));
    const iframe = await screen.findByTitle('Trailer: Dune: Part Two');
    expect(iframe.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/Way9Dexny3w');
    expect(screen.getByText(/Trailer được phát qua YouTube/i)).toBeTruthy();
    const external = screen.getByRole('link', { name: 'Mở trên YouTube' });
    expect(external.getAttribute('href')).toBe('https://www.youtube.com/watch?v=Way9Dexny3w');
    expect(external.getAttribute('target')).toBe('_blank');
    external.focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng trailer' }));
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(iframe.isConnected).toBe(false);

    cleanup();
    render(
      <MemoryRouter>
        <MovieCard
          movie={{
            id,
            title: 'Thành Phố Ánh Sáng 2099',
            status: 'coming_soon',
            rating: 'T16',
            format: 'IMAX',
            posterUrl: '/posters/b12-movie-16.svg',
            trailerUrl: 'https://www.youtube.com/watch?v=UXqq0ZvbOnk',
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: /Video Minh Họa|Xem Trailer/i })).toBeNull();
    expect(screen.getByRole('link', { name: /Thông tin/i })).toBeTruthy();
  });

  it('allows AdminMoviesPage to edit and validate a seeded movie with relative /posters/b12-movie-01.svg posterUrl', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Mai',
            durationMinutes: 131,
            posterUrl: '/posters/b12-movie-01.svg',
            trailerUrl: 'https://www.youtube.com/watch?v=PVGeM40dABA',
            genre: 'Tâm lý, Tình cảm',
            director: 'Trấn Thành',
            cast: 'Phương Anh Đào',
            releaseDate: '2024-02-10',
            rating: 'T18',
            format: '2D',
            language: 'Tiếng Việt',
            status: 'now_showing',
          },
        ],
        pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
      }),
    })));

    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={['/admin/movies']}>
          <AdminMoviesPage />
        </MemoryRouter>
      </AppProviders>,
    );

    const editBtn = await screen.findByRole('button', { name: /Sửa/i });
    await user.click(editBtn);
    const posterInput = await screen.findByLabelText(/Poster URL/i);
    expect(posterInput.getAttribute('type')).toBe('text');
    expect(posterInput.value).toBe('/posters/b12-movie-01.svg');
    expect(posterInput.checkValidity()).toBe(true);
  });
});
