// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { AppProviders } from '../../app/AppProviders.jsx';
import { MovieDetailPage } from './MovieDetailPage.jsx';
import { FALLBACK_CINEMAS, FALLBACK_MOVIES } from './movie.api.js';

// A-16 (#158): a stored movie field is data, never markup or a script URL. Catalogue text comes from the Admin
// form and the API returns it verbatim, so the page itself must neutralise it. grep for innerHTML is not evidence.
const ID = '11111111-1111-4111-8111-111111111111';
const script = '<script>window.__xss = 1</script>';
const image = '<img src=x onerror="window.__xss = 2">';

function renderMovie(movie) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const target = String(url);
    if (target.includes('/movies/')) return { ok: true, json: async () => ({ data: { ...FALLBACK_MOVIES[0], id: ID, ...movie } }) };
    if (target.includes('/cinemas')) return { ok: true, json: async () => ({ data: FALLBACK_CINEMAS }) };
    return { ok: true, json: async () => ({ data: [] }) };
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[`/movies/${ID}`]}>
        <Routes><Route path="/movies/:id" element={<MovieDetailPage />} /></Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.__xss;
});

describe('movie detail page treats catalogue fields as text', () => {
  it('shows a script or onerror payload in the title and description as literal text', async () => {
    const { container } = renderMovie({ title: script, description: image, genre: image });
    await screen.findAllByText(script, { exact: false });
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img[onerror]')).toBeNull();
    // The DOM, not the serialized string: "<script>" inside an attribute value such as alt="..." is still plain text.
    expect(container.querySelectorAll('script, [onerror], [onload], [onclick]')).toHaveLength(0);
    expect(window.__xss).toBeUndefined();
  });

  it('does not leave a runnable javascript: or data: link for the trailer', async () => {
    for (const trailerUrl of ['javascript:window.__xss=3', 'JaVaScRiPt:window.__xss=4', 'data:text/html,<script>window.__xss=5</script>']) {
      const { container } = renderMovie({ title: 'Trailer test', trailerUrl });
      await screen.findAllByText('Trailer test');
      expect(screen.queryByRole('button', { name: /Xem Trailer/i })).toBeNull();
      expect(screen.queryByRole('link', { name: trailerUrl })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Mở trên YouTube' })).toBeNull();
      expect(container.querySelector('iframe, a[href^="javascript:" i], a[href^="data:" i]')).toBeNull();
      expect(window.__xss).toBeUndefined();
      cleanup();
    }
  });

  it('keeps noreferrer on the external link for a valid trailer', async () => {
      const user = userEvent.setup();
      const trailerUrl = 'https://www.youtube.com/watch?v=Way9Dexny3w';
      renderMovie({ title: 'Trailer test', trailerUrl });
      await user.click(await screen.findByRole('button', { name: /Xem Trailer/i }));
      const link = await screen.findByRole('link', { name: 'Mở trên YouTube' });
      expect(link.getAttribute('href')).toBe(trailerUrl);
      const href = link.getAttribute('href') ?? '';
      // React 19 rewrites javascript: URLs into a throwing stub, so clicking can never run attacker code.
      expect(/^javascript:(?!throw new Error\('React has blocked a javascript: URL)/i.test(href)).toBe(false);
      expect(link.getAttribute('rel')).toContain('noreferrer');
      link.addEventListener('click', (event) => event.preventDefault());
      link.click();
      expect(window.__xss).toBeUndefined();
      cleanup();
  });
});
