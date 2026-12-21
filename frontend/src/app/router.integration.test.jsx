// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { publicCinemaKeys } from '../features/cinema/cinema.keys.js';
import { AppProviders } from './AppProviders.jsx';
import { createAppRoutes } from './router.jsx';
import vercelConfig from '../../vercel.json';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function setup(path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(createAppRoutes(client), { initialEntries: [path] });
  const view = render(<AppProviders queryClient={client}><RouterProvider router={router} /></AppProviders>);
  return { ...view, client };
}
it('keeps a verified ticket and QR data between lazy routes and discards it on reload', async () => {
  const qrDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    json: async () => ({
      data: url.endsWith('/request')
        ? { lookupId: 'lookup', message: 'Đã gửi mã' }
        : {
            booking: { referenceCode: 'ABC123' },
            tickets: [
              {
                ticketId: 'ticket-01',
                movieTitle: 'Mai',
                cinemaName: 'CGV Vincom Đồng Khởi',
                roomName: 'Phòng 01',
                startsAt: '2026-11-25T12:00:00.000Z',
                seatLabel: 'A4',
                status: 'valid',
                qrDataUrl,
              },
            ],
            emailSent: true,
          },
    }),
  })));
  // Lazy routes may resolve slowly under parallel Vitest workers.
  const user = userEvent.setup();
  const first = setup('/tickets');
  await user.type(await screen.findByLabelText('Mã đặt vé', {}, { timeout: 5000 }), 'ABC123');
  await user.type(screen.getByLabelText('Email nhận vé'), 'test@example.test');
  await user.click(screen.getByRole('button', { name: 'Gửi mã xác minh' }));
  await user.type(await screen.findByLabelText('Mã xác minh gồm 6 chữ số', {}, { timeout: 5000 }), '123456');
  await user.click(screen.getByRole('button', { name: 'Xác minh và xem vé' }));
  expect(await screen.findByRole('heading', { name: 'Vé điện tử' }, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText('ABC123')).toBeTruthy();
  expect(screen.getByText('Mai')).toBeTruthy();
  expect(screen.getByText(/Ghế:\s*A4/)).toBeTruthy();
  const qrImg = screen.getByAltText('Mã QR cho ghế A4');
  expect(qrImg.getAttribute('src')).toBe(qrDataUrl);
  first.unmount();
  setup('/tickets/detail');
  expect(await screen.findByRole('heading', { name: 'Tra cứu vé điện tử' }, { timeout: 5000 })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Vé điện tử' })).toBeNull();
  expect(screen.queryByAltText('Mã QR cho ghế A4')).toBeNull();
}, 20000);

it('opens the real seat snapshot for the showtime selected on the movie page', async () => {
  const movieId = '11111111-1111-4111-8111-111111111111';
  const showtimeId = '22222222-2222-4222-8222-222222222222';
  const fetchMock = vi.fn(async (url) => {
    const path = String(url);
    if (path.includes(`/showtimes/${showtimeId}/seats`)) {
      return { ok: true, json: async () => ({ data: [
        { seatId: 'seat-a1', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', amountVnd: 85000, couplePairId: null },
      ] }) };
    }
    if (path.includes('/showtimes?')) {
      return { ok: true, json: async () => ({ data: [{
        id: showtimeId, cinemaId: 'cinema', cinemaName: 'Rạp thử', roomName: 'Phòng 1',
        startsAt: new Date(Date.now() + 3_600_000).toISOString(),
        endsAt: new Date(Date.now() + 7_200_000).toISOString(), prices: [],
      }] }) };
    }
    if (path.includes(`/movies/${movieId}`)) {
      return { ok: true, json: async () => ({ data: { id: movieId, title: 'Phim thử', status: 'now_showing' } }) };
    }
    return { ok: true, json: async () => ({ data: [] }) };
  });

  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  setup(`/movies/${movieId}`);

  const slot = await screen.findByTestId(`showtime-slot-${showtimeId}`, {}, { timeout: 5000 });
  expect(slot.disabled).toBe(false);
  await user.click(slot);
  const seat = await screen.findByRole('button', { name: /Ghế thường A1, Còn trống/ }, { timeout: 5000 });
  expect(seat).toBeTruthy();
  await user.click(seat);
  expect(screen.getByRole('link', { name: 'Tiếp tục đặt vé' }).getAttribute('href'))
    .toBe(`/booking/checkout?showtimeId=${showtimeId}&seatIds=seat-a1`);
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/v1/showtimes/${showtimeId}/seats`,
    expect.objectContaining({ cache: 'no-store' }),
  );
  expect(screen.getByText(/chưa giữ ghế hoặc tạo đơn đặt vé/)).toBeTruthy();
  await user.click(screen.getByRole('link', { name: 'Tiếp tục đặt vé' }));
  expect(await screen.findByRole('heading', { name: 'Đặt vé xem phim' }, { timeout: 5000 })).toBeTruthy();
}, 20000);

it('keeps /booking/demo as a local selectable preview without starting checkout', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  setup('/booking/demo?showtimeId=ignored');

  expect(await screen.findByRole('heading', { name: 'Sơ đồ ghế mẫu' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: /Ghế thường A1, Còn trống/ }));
  expect(screen.getByText('A1')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Đặt vé xem phim' })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('blocks started showtimes at render and click time and does not invent a price', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const movieId = '11111111-1111-4111-8111-111111111111';
  const fetchMock = vi.fn(async (url) => {
    const path = String(url);
    if (path.includes('/showtimes?')) {
      return { ok: true, json: async () => ({ data: [
        { id: 'past', startsAt: new Date(now - 1).toISOString(), endsAt: new Date(now + 60000).toISOString(), prices: [] },
        { id: 'boundary', startsAt: new Date(now).toISOString(), endsAt: new Date(now + 60000).toISOString(), prices: [] },
        { id: 'future', startsAt: new Date(now + 10000).toISOString(), endsAt: new Date(now + 60000).toISOString(), prices: [] },
        { id: 'zero', startsAt: new Date(now + 60000).toISOString(), endsAt: new Date(now + 120000).toISOString(), prices: [{ amountVnd: 0 }] },
      ] }) };
    }
    if (path.includes(`/movies/${movieId}`)) {
      return { ok: true, json: async () => ({ data: { id: movieId, title: 'Phim thử', status: 'now_showing' } }) };
    }
    return { ok: true, json: async () => ({ data: [] }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  setup(`/movies/${movieId}`);

  expect((await screen.findByTestId('showtime-slot-past')).disabled).toBe(true);
  expect(screen.getByTestId('showtime-slot-boundary').disabled).toBe(true);
  const future = screen.getByTestId('showtime-slot-future');
  expect(future.disabled).toBe(false);
  expect(within(future).getByText('Chưa có giá')).toBeTruthy();
  expect(within(screen.getByTestId('showtime-slot-zero')).getByText(/Từ 0/)).toBeTruthy();
  clock.mockReturnValue(now + 10000);
  fireEvent.click(future);
  expect(future.disabled).toBe(true);
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/seats'))).toBe(false);
});

it.each(['guest', 'customer'])('opens the public cinema list through the lazy app route as a %s', async (role) => {
  const email = 'customer@example.test';
  const fetch = vi.fn(async (url) => {
    if (url === '/api/v1/auth/login') {
      return { ok: true, json: async () => ({ data: { accessToken: 'test-access', userId: 'customer', expiresIn: 900 } }) };
    }
    if (url === '/api/v1/users/me') {
      return { ok: true, json: async () => ({ data: { id: 'customer', email, role: 'customer', emailVerified: true } }) };
    }
    return {
      ok: true,
      json: async () => ({
        data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Rạp công khai', address: 'Hà Nội' }],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      }),
    };
  });
  vi.stubGlobal('fetch', fetch);

  if (role === 'customer') {
    setup('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), email);
    await user.type(screen.getByLabelText('Mật khẩu'), 'Password1');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('link', { name: 'Hệ thống cụm rạp' }));
  } else {
    setup('/cinemas');
  }

  expect(await screen.findByRole('heading', { name: 'Rạp công khai' })).toBeTruthy();
  expect(screen.queryByText(/Trang mẫu/)).toBeNull();
});

const historyPath = '/account/bookings';
const bookingDetailPath = historyPath + '/ABC123';

function setupAccount(path, role) {
  const fetch = vi.fn(async (url) => {
    const response = (payload) => ({ ok: true, json: async () => payload });
    if (url === '/api/v1/auth/login') {
      return response({ data: { accessToken: 'test-access', userId: role, expiresIn: 900 } });
    }
    if (url === '/api/v1/users/me') {
      return response({ data: { id: role, email: 'test@example.test', role, emailVerified: true } });
    }
    if (url.startsWith('/api/v1/bookings/me?')) {
      return response({ data: [{ referenceCode: 'ABC123', status: 'confirmed', totalAmountVnd: 100000 }] });
    }
    if (url === '/api/v1/bookings/ABC123') {
      return response({ data: { referenceCode: 'ABC123', status: 'confirmed', totalAmountVnd: 100000 } });
    }
    throw new Error('Unexpected test request');
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient();
  const router = createMemoryRouter(createAppRoutes(client), { initialEntries: [path] });
  render(<AppProviders queryClient={client}><RouterProvider router={router} /></AppProviders>);
  return { router, fetch, user: userEvent.setup() };
}

async function loginAccount(user) {
  await user.type(await screen.findByLabelText('Email'), 'test@example.test');
  await user.type(screen.getByLabelText('Mật khẩu'), 'Password1');
  await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}

it.each([historyPath + '?page=2&status=confirmed', bookingDetailPath])('redirects a guest from %s and preserves the return path', async (path) => {
  const { router, fetch } = setupAccount(path);
  await screen.findByRole('heading', { name: 'Đăng nhập' });
  expect(router.state.location.pathname).toBe('/login');
  expect(router.state.location.state).toEqual({ from: path });
  expect(screen.queryByRole('link', { name: 'Vé của tôi' })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['admin', historyPath],
  ['staff', bookingDetailPath],
  ['manager', historyPath],
])('forbids a signed-in %s from %s and hides customer links', async (role, path) => {
  const { router, fetch, user } = setupAccount(path, role);
  await loginAccount(user);
  expect((await screen.findByRole('alert')).textContent).toContain('Bạn không có quyền truy cập trang này.');
  expect(router.state.location.pathname).toBe(path);
  expect(screen.queryByRole('link', { name: 'Vé của tôi' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'test@example.test' })).toBeNull();
  await user.click(screen.getByLabelText('Tài khoản của tôi'));
  await user.click(screen.getByRole('link', { name: 'Hồ sơ cá nhân' }));
  await screen.findByRole('heading', { name: 'Hồ sơ tài khoản' });
  expect(screen.queryByRole('link', { name: 'Lịch sử đặt vé' })).toBeNull();
  expect(fetch.mock.calls.some(([url]) => url.startsWith('/api/v1/bookings/'))).toBe(false);
});

it('opens both lazy customer routes and shows the links in navigation and profile', async () => {
  const { user, fetch } = setupAccount(historyPath, 'customer');
  await loginAccount(user);
  expect(await screen.findByRole('heading', { name: 'ABC123' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Vé của tôi' }).getAttribute('href')).toBe(historyPath);
  await user.click(screen.getByRole('button', { name: 'Mở menu' }));
  expect(screen.getAllByRole('link', { name: 'Vé của tôi' })).toHaveLength(2);
  await user.click(screen.getByRole('link', { name: 'Hồ sơ' }));
  const profileLink = await within(screen.getByRole('main')).findByRole('link', { name: 'Lịch sử đặt vé' });
  expect(profileLink.getAttribute('href')).toBe(historyPath);
  await user.click(profileLink);
  await user.click(await screen.findByRole('link', { name: 'Xem chi tiết' }));
  expect(await screen.findByRole('heading', { name: 'Chi tiết đặt vé' })).toBeTruthy();
  expect(await screen.findByRole('heading', { name: 'ABC123' })).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith('/api/v1/bookings/ABC123', expect.objectContaining({
    headers: { Authorization: 'Bearer test-access' },
  }));
});

it('opens the actual admin bookings page after authentication', async () => {
  const { user } = setupAccount('/admin/bookings', 'admin');
  await loginAccount(user);
  expect(await screen.findByRole('heading', { name: 'Quản Lý Đơn Đặt Vé' }, { timeout: 5000 })).toBeTruthy();
  expect(screen.queryByText(/Trang mẫu/)).toBeNull();
});

it.each([
  ['/cinemas?page=2&q=%20Hanoi%20', 2],
  ['/cinemas?page=2.5&q=%20Hanoi%20', 1],
])('renders %s from the loader cache without a second request', async (path, page) => {
  const data = [{ id: 'c1', name: 'Rạp từ bộ nhớ đệm', address: 'Hà Nội' }];
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data }) });
  vi.stubGlobal('fetch', fetch);
  const { client } = setup(path);
  expect(createAppRoutes(client)[0].children.find((route) => route.path === '/cinemas').loader).toBeTypeOf('function');
  expect(await screen.findByRole('heading', { name: data[0].name })).toBeTruthy();
  expect(client.getQueryData(publicCinemaKeys.list({ page, limit: 10, q: 'Hanoi' }))).toEqual({ data });
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `/api/v1/cinemas?page=${page}&limit=10&q=Hanoi`,
    expect.objectContaining({ headers: {} }),
  );
});

it('shows the cinema query retry UI when its loader request fails', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { message: 'Đang bảo trì' } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ id: 'c1', name: 'Rạp đã tải lại' }] }) });
  vi.stubGlobal('fetch', fetch);
  setup('/cinemas');
  expect((await screen.findByRole('alert')).textContent).toContain('Đang bảo trì');
  expect(fetch).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByRole('heading', { name: 'Rạp đã tải lại' })).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  '/login', '/register', '/forgot-password', '/reset-password', '/verify-email',
  '/profile', '/account/bookings', '/account/bookings/ABC123',
  '/booking/checkout', '/tickets', '/tickets/detail', '/admin', '/admin/checkin',
])('cloud-preview guards %s without mounting private functionality', async (path) => {
  vi.stubEnv('MODE', 'cloud-preview');
  window.sessionStorage.removeItem('cinema.session-user-id');
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  setup(path);
  expect(await screen.findByRole('heading', { name: 'Chức năng chỉ có trong demo Docker' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đăng nhập' })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('cloud-preview keeps public movie navigation but hides unavailable desktop, mobile and footer actions', async () => {
  vi.stubEnv('MODE', 'cloud-preview');
  vi.stubEnv('VITE_DEMO_FALLBACK', 'false');
  window.sessionStorage.removeItem('cinema.session-user-id');
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: [], pagination: { page: 1, limit: 8, total: 0, totalPages: 1 } }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  setup('/movies');
  expect(await screen.findByRole('heading', { name: 'Danh Mục Phim Chiếu Rạp' }, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText(/Cloud Preview · Chỉ xem danh mục và sơ đồ ghế/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Xem phim' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Đăng nhập' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Tra cứu vé' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Đặt vé' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Mở menu' }));
  const mobile = within(screen.getByRole('navigation', { name: 'Điều hướng di động' }));
  expect(mobile.getByRole('link', { name: 'Xem phim' })).toBeTruthy();
  expect(mobile.queryByRole('link', { name: /Đăng nhập|Tra cứu vé|Đặt vé/ })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Tra cứu vé' })).toBeNull();
  expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/v1/movies'))).toBe(true);
});

it('cloud-preview allows seat inspection but never shows checkout after selection', async () => {
  vi.stubEnv('MODE', 'cloud-preview');
  window.sessionStorage.removeItem('cinema.session-user-id');
  const showtimeId = '22222222-2222-4222-8222-222222222222';
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ data: [
    { seatId: 'seat-a1', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', amountVnd: 85000, couplePairId: null },
  ] }) }));
  vi.stubGlobal('fetch', fetchMock);
  setup(`/booking/showtimes/${showtimeId}/seats`);
  const seat = await screen.findByRole('button', { name: /Ghế thường A1, Còn trống/ }, { timeout: 5000 });
  await userEvent.click(seat);
  expect(seat.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/Cloud Preview: lựa chọn thử, không giữ ghế hoặc tạo đơn/)).toBeTruthy();
  expect(screen.getByText(/Giá tham khảo theo ghế hiện tại/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Tiếp tục đặt vé' })).toBeNull();
  expect(fetchMock).toHaveBeenCalledWith(`/api/v1/showtimes/${showtimeId}/seats`, expect.objectContaining({ cache: 'no-store' }));
  expect(fetchMock.mock.calls.every(([url]) => String(url).endsWith('/seats'))).toBe(true);
});

it('keeps Vercel SPA deep links aligned with every deployed React Router path', () => {
  const spaSources = vercelConfig.rewrites
    .filter(({ destination }) => destination === '/index.html')
    .map(({ source }) => source);
  // Only explicit paths and named path-family rewrites; never a global SPA fallback.
  const covers = (source, path) => {
    if (!source.endsWith('/:path*')) return source === path;
    const prefix = source.slice(0, -'/:path*'.length);
    return Boolean(prefix) && (path === prefix || path.startsWith(prefix + '/'));
  };
  const resolved = [];
  function visit(routes, parent = '') {
    for (const route of routes) {
      const path = route.path == null ? parent : route.path.startsWith('/')
        ? route.path : `${parent.replace(/\/$/, '')}/${route.path}`;
      if (route.path && route.path !== '*') resolved.push(path);
      if (route.children) visit(route.children, path);
    }
  }
  visit(createAppRoutes());
  // Root is served by the index file; UI showcase is deliberately test-only.
  for (const path of resolved.filter(path => path !== '/' && path !== '/ui-showcase')) {
    expect(spaSources.some(source => covers(source, path)), `Missing Vercel SPA rewrite for ${path}`).toBe(true);
  }
  for (const path of ['/api', '/api/v1/unknown', '/internal', '/internal/v1/payments/refund',
    '/share', '/share/movies/id', '/docs', '/docs/index.html', '/openapi.json',
    '/assets/index.js', '/favicon.ico', '/ui-showcase']) {
    expect(spaSources.some(source => covers(source, path)), `Unexpected SPA rewrite for ${path}`).toBe(false);
  }
});
