import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

test('D10-F05 real catalog API, card navigation and SPA direct refresh', async ({ page, request }) => {
  const response = await request.get('/api/v1/movies', { params: { page: 1, limit: 8 } });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(Array.isArray(body.data)).toBe(true);
  expect(body.data.length, 'QA seed must supply catalog movies').toBeGreaterThan(0);
  const movie = body.data[0];
  const load = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/movies' && r.request().method() === 'GET');
  await page.goto('/movies', { waitUntil: 'domcontentloaded' });
  expect((await load).status()).toBe(200);
  await expect(page.getByTestId('movie-list-page')).toBeVisible();
  const card = page.getByTestId(`movie-card-${movie.id}`);
  await expect(card).toBeVisible();
  await card.getByRole('link', { name: movie.title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/movies/${movie.id}$`));
  await expect(page.getByTestId('movie-detail-page').getByRole('heading', { level: 1 })).toHaveText(movie.title);
  expect((await page.reload({ waitUntil: 'domcontentloaded' })).status()).toBe(200);
  await expect(page.getByTestId('movie-detail-page').getByRole('heading', { level: 1 })).toHaveText(movie.title);
});

test('D10-F06 catalog search and unknown movie return real results/empty state', async ({ page, request }) => {
  const known = await request.get('/api/v1/movies', { params: { q: 'Mai', page: 1, limit: 8 } });
  expect(known.status()).toBe(200);
  const match = (await known.json()).data.find(movie => movie.title === 'Mai');
  expect(Boolean(match), 'Expected seeded Mai movie in real search').toBe(true);
  await page.goto('/movies?search=Mai', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId(`movie-card-${match.id}`)).toBeVisible();
  const term = `d10-no-match-${randomUUID()}`;
  const api = await request.get('/api/v1/movies', { params: { q: term, page: 1, limit: 8 } });
  expect(api.status()).toBe(200);
  expect((await api.json()).data).toEqual([]);
  await page.goto(`/movies?search=${encodeURIComponent(term)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('movie-empty-state')).toBeVisible();
  await expect(page.getByTestId('movie-error-state')).toHaveCount(0);
});

for (const width of [360, 768, 1280]) {
  test(`D10-F07 public catalog and home fit viewport ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-movie-section')).toBeVisible();
    await expect(page.getByTestId('home-movie-section').getByTestId(/^movie-card-/).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.goto('/movies', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('movie-list-page')).toBeVisible();
    await expect(page.getByTestId(/^movie-card-/).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
}
