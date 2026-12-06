// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { CinemaListPage } from './CinemaListPage.jsx';

const cinema = { id: '11111111-1111-4111-8111-111111111111', name: 'Rạp Tháng Tám', address: 'Hà Nội' };
const listUrl = '/api/v1/cinemas?page=1&limit=10';
const response = (data = [cinema], page = 1, total = data.length) => ({
  ok: true,
  json: async () => ({ data, pagination: { page, limit: 10, total, totalPages: Math.ceil(total / 10) } }),
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(path = '/cinemas', fetch = vi.fn().mockResolvedValue(response())) {
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: '/cinemas', element: <CinemaListPage /> },
    { path: '/movies', element: <h1>Phim</h1> },
  ], { initialEntries: [path] });
  const view = render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { ...view, fetch, router, user: userEvent.setup() };
}

const searchInput = () => screen.getByRole('textbox', { name: 'Tìm theo tên hoặc địa chỉ' });
const button = (name) => screen.getByRole('button', { name });

it('lists cinema names and addresses for guests and links to the movie filter', async () => {
  const { fetch } = setup('/cinemas?page=2.5', vi.fn().mockResolvedValue(response([
    cinema, { ...cinema, id: '22222222-2222-4222-8222-222222222222', name: 'Rạp mới', address: null },
  ])));
  expect(await screen.findByRole('heading', { name: cinema.name })).toBeTruthy();
  expect(screen.getByText(cinema.address)).toBeTruthy();
  expect(screen.getByText('Chưa cập nhật địa chỉ')).toBeTruthy();
  const links = screen.getAllByRole('link', { name: 'Xem phim tại rạp' });
  expect(links).toHaveLength(2);
  expect(links[0].getAttribute('href')).toBe(`/movies?cinemaId=${cinema.id}`);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(listUrl, expect.objectContaining({ method: 'GET', headers: {} }));
  expect(screen.queryByRole('navigation', { name: 'Phân trang cụm rạp' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^(Thêm|Sửa|Xóa)/ })).toBeNull();
});

it('supports keyboard search and navigation, preserving the search on Back', async () => {
  const { user, fetch, router } = setup('/cinemas?page=2');
  await user.tab();
  expect(document.activeElement).toBe(searchInput());
  await user.tab();
  expect(document.activeElement).toBe(button('Tìm kiếm'));
  await user.tab({ shift: true });
  await user.type(searchInput(), '  Hà Nội  {Enter}');
  await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(`${listUrl}&q=H%C3%A0%20N%E1%BB%99i`, expect.anything()));
  const link = await screen.findByRole('link', { name: 'Xem phim tại rạp' });
  searchInput().focus();
  await user.tab();
  expect(document.activeElement).toBe(button('Tìm kiếm'));
  await user.tab();
  expect(document.activeElement).toBe(button('Xóa từ khóa'));
  await user.tab();
  expect(document.activeElement).toBe(link);
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('heading', { name: 'Phim' })).toBeTruthy();
  await router.navigate(-1);
  await screen.findByRole('heading', { name: cinema.name });
  expect(searchInput().value).toBe('Hà Nội');
  expect(router.state.location.search).toBe('?q=H%C3%A0+N%E1%BB%99i');
});

it.each(['submit', 'clear'])('returns to the default request on %s', async (action) => {
  const { user, fetch, router } = setup('/cinemas?q=Hanoi&page=3');
  await screen.findByRole('heading', { name: cinema.name });
  if (action === 'submit') {
    await user.clear(searchInput());
    await user.type(searchInput(), '   {Enter}');
  } else {
    await user.click(button('Xóa từ khóa'));
  }
  await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(listUrl, expect.anything()));
  expect(router.state.location.search).toBe('');
  expect(searchInput().value).toBe('');
  expect(screen.queryByRole('button', { name: 'Xóa từ khóa' })).toBeNull();
});

it('uses API pagination and disables controls at both ends', async () => {
  const { user, fetch } = setup('/cinemas?q=Hanoi', vi.fn(async (url) => (
    response([cinema], url.includes('page=2') ? 2 : 1, 11)
  )));
  await screen.findByText('Trang 1 / 2');
  expect(button('Trước').disabled).toBe(true);
  await user.click(button('Sau'));
  await screen.findByText('Trang 2 / 2');
  expect(fetch).toHaveBeenLastCalledWith('/api/v1/cinemas?page=2&limit=10&q=Hanoi', expect.anything());
  expect(button('Sau').disabled).toBe(true);
  await user.click(button('Trước'));
  await screen.findByText('Trang 1 / 2');
  expect(fetch).toHaveBeenLastCalledWith(`${listUrl}&q=Hanoi`, expect.anything());
});

it('shows loading, the API error, and results after retry', async () => {
  let resolveFetch;
  const { user } = setup('/cinemas', vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { resolveFetch = resolve; }))
    .mockResolvedValueOnce(response()));
  expect(screen.getByRole('status').textContent).toContain('Đang tải');
  resolveFetch({ ok: false, status: 503, json: async () => ({ error: { message: 'Máy chủ đang bảo trì' } }) });
  expect((await screen.findByRole('alert')).textContent).toContain('Máy chủ đang bảo trì');
  await user.click(button('Thử lại'));
  expect(await screen.findByRole('heading', { name: cinema.name })).toBeTruthy();
});

it('shows an empty catalogue without search', async () => {
  setup('/cinemas', vi.fn().mockResolvedValue(response([])));
  expect(await screen.findByRole('heading', { name: 'Chưa có cụm rạp nào' })).toBeTruthy();
});

it.each([
  ['/cinemas?q=missing', response([]), 'Không tìm thấy cụm rạp phù hợp', 'Xóa từ khóa'],
  ['/cinemas?page=5', response([], 5, 1), 'Trang này không có cụm rạp', 'Về trang đầu'],
])('recovers from an empty result at %s', async (path, empty, heading, action) => {
  const { user, fetch } = setup(path, vi.fn().mockResolvedValueOnce(empty).mockResolvedValue(response()));
  await screen.findByRole('heading', { name: heading });
  const actions = screen.getAllByRole('button', { name: action });
  await user.click(actions.at(-1));
  expect(await screen.findByRole('heading', { name: cinema.name })).toBeTruthy();
  expect(fetch).toHaveBeenLastCalledWith(listUrl, expect.anything());
});

it('renders markup in API strings as inert text', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const address = '<script>alert(1)</script>';
  const { container } = setup('/cinemas', vi.fn().mockResolvedValue(response([{ ...cinema, name, address }])));
  expect(await screen.findByRole('heading', { name })).toBeTruthy();
  expect(screen.getByText(address)).toBeTruthy();
  expect(container.querySelector('img, script')).toBeNull();
});
