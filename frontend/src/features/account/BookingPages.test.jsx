// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthProvider.jsx';
import { formatVnd as rawFormatVnd } from '@/lib/format';

import { BookingDetailPage } from './BookingDetailPage.jsx';
import { BookingHistoryPage } from './BookingHistoryPage.jsx';

// Intl emits a no-break space; Testing Library only normalizes the DOM text, not the query string.
const formatVnd = (value) => rawFormatVnd(value).replace(/\s/g, ' ');

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: vi.fn() }));

const listPath = '/account/bookings';
const listUrl = '/api/v1/bookings/me?page=1&limit=10';
const detailPath = listPath + '/ABC123';
const booking = { referenceCode: 'ABC123', status: 'confirmed', totalAmountVnd: 155000 };
const date = '2026-12-06T17:15:00.000Z';
const ok = (payload) => ({ ok: true, json: async () => payload });
const detail = (data = booking) => ok({ data });
const list = (data = [booking], page = 1, total = data.length) => ok({
  data, pagination: { page, limit: 10, total, totalPages: Math.ceil(total / 10) },
});
const failure = (status) => ({
  ok: false, status, json: async () => ({ error: { message: 'Thông tin riêng từ API' } }),
});
const button = (name) => screen.getByRole('button', { name });
const filter = () => screen.getByRole('combobox', { name: 'Trạng thái' });

beforeEach(() => useAuth.mockReturnValue({ user: { id: 'first', role: 'customer' }, token: 'first-token' }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(path, fetch, client = new QueryClient()) {
  vi.stubGlobal('fetch', fetch);
  const router = createMemoryRouter([
    { path: listPath, element: <BookingHistoryPage /> },
    { path: listPath + '/:referenceCode', element: <BookingDetailPage /> },
    { path: '/login', element: <p>Trang đăng nhập</p> },
  ], { initialEntries: [path] });

  const view = render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { ...view, fetch, client, router, user: userEvent.setup() };
}

it('renders one card and one detail link per booking with only supplied optional values', async () => {
  const fetch = vi.fn().mockResolvedValue(list([
    { ...booking, movieTitle: 'Thử phim', cinemaName: 'Rạp A', roomName: 'Phòng A', startsAt: date,
      seatCount: 2, holdExpiresAt: date, seats: ['A1', { label: 'A2' }], combos: [{ name: 'Bắp', quantity: 2 }],
      payment: { status: 'succeeded' }, confirmationStatus: 'processing' },
    { ...booking, referenceCode: 'DEF456', status: 'expired', totalAmountVnd: 0 },
  ]));
  setup(listPath, fetch);
  const heading = await screen.findByRole('heading', { name: 'Thử phim' });
  expect(screen.getByText('ABC123')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sao chép' })).toBeTruthy();
  const full = within(heading.parentElement);
  for (const value of ['Thử phim', 'Rạp A', 'Phòng A', '00:15 · 7/12/2026', 'A1, A2', 'Bắp × 2', '2',
    'Đã ghi nhận thanh toán', 'Đang xác nhận', 'Đã xác nhận', formatVnd(155000)]) {
    expect(full.getAllByText(value).length).toBeGreaterThan(0);
  }
  const minimal = within(screen.getByRole('heading', { name: 'DEF456' }).parentElement);
  expect(minimal.getByText(formatVnd(0))).toBeTruthy();
  expect(minimal.getByText('Hết hạn giữ chỗ')).toBeTruthy();
  for (const label of ['Phim', 'Rạp', 'Phòng', 'Suất chiếu', 'Số ghế', 'Ghế', 'Combo', 'Giữ chỗ đến', 'Thanh toán', 'Xác nhận thanh toán']) {
    expect(minimal.queryByText(label)).toBeNull();
  }
  expect(full.getAllByRole('link')).toHaveLength(1);
  expect(full.getByRole('link', { name: 'Xem chi tiết' }).getAttribute('href')).toBe(detailPath);
  expect(minimal.getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByRole('navigation')).toBeNull();
});

it('uses API pagination, disables both ends and exposes enabled controls to Tab', async () => {
  const { user, fetch } = setup(listPath, vi.fn(async (url) => list([booking], url.includes('page=2') ? 2 : 1, 11)));
  await screen.findByText('Trang 1 / 2');
  expect(button('Trước').disabled).toBe(true);
  await user.tab();
  expect(document.activeElement).toBe(filter());
  for (const className of ['focus-visible:outline-2', 'focus-visible:outline-blue-700']) expect(filter().classList.contains(className)).toBe(true);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Xem chi tiết' }));
  await user.tab();
  expect(document.activeElement).toBe(button('Sau'));
  await user.keyboard('{Enter}');
  await screen.findByText('Trang 2 / 2');
  expect(fetch).toHaveBeenLastCalledWith('/api/v1/bookings/me?page=2&limit=10', expect.anything());
  expect(button('Sau').disabled).toBe(true);
  filter().focus();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(button('Trước'));
  await user.keyboard('{Enter}');
  await screen.findByText('Trang 1 / 2');
  expect(fetch).toHaveBeenLastCalledWith(listUrl, expect.anything());
});

it('resets the page on filter changes and restores page and status from the detail back link', async () => {
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/ABC123')) return detail();
    return list([booking], url.includes('page=2') ? 2 : 1, 11);
  });
  const { user, router } = setup(listPath + '?page=2', fetch);
  await screen.findByText('Trang 2 / 2');
  await user.selectOptions(filter(), 'confirmed');
  await screen.findByText('Trang 1 / 2');
  expect(fetch).toHaveBeenLastCalledWith(listUrl + '&status=confirmed', expect.anything());
  await user.click(button('Sau'));
  await screen.findByText('Trang 2 / 2');
  expect(fetch).toHaveBeenLastCalledWith('/api/v1/bookings/me?page=2&limit=10&status=confirmed', expect.anything());
  await user.click(screen.getByRole('link', { name: 'Xem chi tiết' }));
  await screen.findByRole('heading', { name: 'Vé điện tử' });
  await user.click(screen.getByRole('link', { name: 'Quay lại lịch sử đặt vé' }));
  await screen.findByText('Trang 2 / 2');
  expect(router.state.location.search).toBe('?page=2&status=confirmed');
  expect(filter().value).toBe('confirmed');
});

it.each([
  ['', 'Bạn chưa có đơn đặt vé nào'],
  ['?status=cancelled', 'Không tìm thấy đơn đặt vé phù hợp'],
])('shows the appropriate empty state at %s', async (search, heading) => {
  setup(listPath + search, vi.fn().mockResolvedValue(list([])));
  expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
});

it.each(['0', '-3', '2.5', '2e2', 'oops', '9007199254740992'])('requests page 1 for invalid page %s', async (value) => {
  const { fetch } = setup(listPath + '?page=' + value + '&status=unexpected', vi.fn().mockResolvedValue(list()));
  await screen.findByRole('heading', { name: 'ABC123' });
  expect(fetch).toHaveBeenCalledExactlyOnceWith(listUrl, expect.anything());
  expect(filter().value).toBe('');
});

it('keeps HTML strings inert and wraps long booking values', async () => {
  const movieTitle = '<script>alert(1)</script>';
  const cinemaName = '<img src=x onerror=alert(1)>';
  const roomName = 'A'.repeat(700);
  const { container } = setup(listPath, vi.fn().mockResolvedValue(list([{ ...booking, movieTitle, cinemaName, roomName }])));
  expect(await screen.findByText(movieTitle)).toBeTruthy();
  expect(screen.getByText(cinemaName)).toBeTruthy();
  expect(container.querySelector('script, img')).toBeNull();
  const longText = screen.getByText(roomName);
  expect(longText.closest('.wrap-anywhere')).toBeTruthy();
  expect(longText.closest('.min-w-0')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Xem chi tiết' }).querySelector('button, a')).toBeNull();
});

it('shows loading, generic error and retry without changing browser storage on list or detail', async () => {
  const snapshot = (storage) => Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index);
    return [key, storage.getItem(key)];
  });
  const stores = [window.localStorage, window.sessionStorage];
  stores.forEach((store) => store.setItem('a11-test', 'existing value'));
  try {
    const initial = stores.map(snapshot);
    let resolve;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise((finish) => { resolve = finish; }))
      .mockResolvedValueOnce(list()).mockResolvedValueOnce(detail());
    const { user } = setup(listPath, fetch);
    expect(screen.getByRole('status').textContent).toContain('Đang tải lịch sử đặt vé');
    resolve(failure(503));
    expect((await screen.findByRole('alert')).textContent).toContain('Không thể tải lịch sử đặt vé');
    expect(stores.map(snapshot)).toEqual(initial);
    await user.click(button('Thử lại'));
    await screen.findByRole('heading', { name: 'ABC123' });
    expect(stores.map(snapshot)).toEqual(initial);
    await user.click(screen.getByRole('link', { name: 'Xem chi tiết' }));
    await screen.findByRole('heading', { name: 'Vé điện tử' });
    expect(stores.map(snapshot)).toEqual(initial);
  } finally {
    stores.forEach((store) => store.removeItem('a11-test'));
  }
});

it('gives the detail back link a minimum 24px target height', async () => {
  setup(detailPath, vi.fn().mockResolvedValue(detail()));
  const link = await screen.findByRole('link', { name: 'Quay lại lịch sử đặt vé' });
  // jsdom has no layout, so check the classes that establish the target height.
  for (const className of ['inline-flex', 'items-center', 'min-h-6']) expect(link.classList.contains(className)).toBe(true);
});

it('keeps the e-ticket section unavailable and unlinked for a pending booking', async () => {
  setup(detailPath, vi.fn().mockResolvedValue(detail({ ...booking, status: 'pending', bookingId: 'booking-id', holdExpiresAt: date })));
  await screen.findByRole('heading', { name: 'ABC123' });
  const ticket = screen.getByRole('region', { name: 'Vé điện tử' });
  expect(within(ticket).getByText('Chưa khả dụng')).toBeTruthy();
  expect(within(ticket).queryByRole('link')).toBeNull();
});

const eligible = { ...booking, bookingId: 'booking-id', tickets: { byStatus: { used: 0, cancelled: 0 } } };

it.each([
  ['cancelled', { status: 'cancelled' }],
  ['expired', { status: 'expired' }],
  ['refund pending (confirmationStatus)', { confirmationStatus: 'refund_pending' }],
  ['refunded (confirmationStatus)', { confirmationStatus: 'refunded' }],
  ['payment refunded', { payment: { status: 'refunded' } }],
  ['cancellation in progress', { cancellation: { status: 'refund_pending' } }],
  ['cancelled tickets', { tickets: { byStatus: { used: 0, cancelled: 1 } } }],
  ['unknown ticket counts', { tickets: undefined }],
])('hides the ticket lookup link when the booking is %s', async (_name, patch) => {
  setup(detailPath, vi.fn().mockResolvedValue(detail({ ...eligible, ...patch })));
  await screen.findByRole('heading', { name: 'ABC123' });
  const ticket = screen.getByRole('region', { name: 'Vé điện tử' });
  expect(within(ticket).queryByRole('link')).toBeNull();
  expect(within(ticket).getByText('Chưa khả dụng')).toBeTruthy();
});

it('hides the ticket lookup link right after a cancellation response, before the refetch finishes', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(detail(eligible))
    .mockResolvedValueOnce({ ok: true, status: 202, json: async () => ({ data: { cancellationStatus: 'refund_pending' } }) })
    .mockResolvedValue(new Promise(() => {}));
  const { user } = setup(detailPath, fetch);
  await user.click(await screen.findByRole('button', { name: 'Hủy đặt vé' }));
  await user.click(button('Xác nhận hủy'));
  await screen.findByText('Đã gửi yêu cầu hủy, đang chờ hoàn tiền.');
  expect(within(screen.getByRole('region', { name: 'Vé điện tử' })).queryByRole('link')).toBeNull();
});

it('renders detail without ticket credentials or QR and offers cancellation when eligible', async () => {
  const { container } = setup(detailPath, vi.fn().mockResolvedValue(detail({
    ...booking, bookingId: 'booking-id', tickets: { byStatus: { used: 0, cancelled: 0 } }, movieTitle: 'Phim A', holdExpiresAt: date, seats: ['A1'], qrDataUrl: 'secret-qr', ticketToken: 'secret-token',
  })));
  expect(await screen.findByRole('heading', { name: 'ABC123' })).toBeTruthy();
  expect(screen.getByText('Phim A')).toBeTruthy();
  expect(screen.getByText('A1')).toBeTruthy();
  expect(screen.getByText(formatVnd(155000))).toBeTruthy();
  expect(screen.queryByText('Giữ chỗ đến')).toBeNull();
  const ticket = screen.getByRole('region', { name: 'Vé điện tử' });
  expect(within(ticket).queryByText('Chưa khả dụng')).toBeNull();
  const lookup = within(ticket).getByRole('link', { name: 'Tra cứu vé bảo mật' });
  expect(lookup.getAttribute('href')).toBe('/tickets');
  for (const className of ['min-h-6', 'focus-visible:outline-2', 'focus-visible:outline-blue-700']) expect(lookup.classList.contains(className)).toBe(true);
  expect(container.querySelector('img, svg, canvas')).toBeNull();
  expect(container.textContent).not.toMatch(/secret-qr|secret-token/);
  expect(screen.getByRole('button', { name: 'Hủy đặt vé' })).toBeTruthy();
});

it.each([detailPath, listPath + '?page=2&status=confirmed'])('offers a login link that returns to %s after a 401', async (path) => {
  const { router, user } = setup(path, vi.fn().mockResolvedValue(failure(401)));
  expect((await screen.findByRole('alert')).textContent).toContain('Cần đăng nhập');
  const link = screen.getByRole('link', { name: 'Đăng nhập' });
  expect(link.getAttribute('href')).toBe('/login');
  await user.click(link);
  await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  expect(router.state.location.state).toEqual({ from: path });
});

it('treats a malformed booking code (HTTP 400) like a missing booking', async () => {
  setup(detailPath, vi.fn().mockResolvedValue(failure(400)));
  expect((await screen.findByRole('alert')).textContent).toBe('Không tìm thấy đơn đặt véVui lòng kiểm tra lại mã đặt vé.');
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
});

it.each([403, 404])('shows identical generic content on HTTP %s', async (status) => {
  setup(detailPath, vi.fn().mockResolvedValue(failure(status)));
  expect((await screen.findByRole('alert')).textContent).toBe('Không tìm thấy đơn đặt véVui lòng kiểm tra lại mã đặt vé.');
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
});

it('can retry a detail request after a server error', async () => {
  const { user, fetch } = setup(detailPath, vi.fn().mockResolvedValueOnce(failure(500)).mockResolvedValueOnce(detail()));
  expect((await screen.findByRole('alert')).textContent).toContain('Không thể tải chi tiết đặt vé');
  await user.click(button('Thử lại'));
  await screen.findByRole('heading', { name: 'ABC123' });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  ['pending', 'Đang chờ thanh toán', false],
  ['confirmed', 'Đã xác nhận', true],
  ['cancelled', 'Đã hủy', false],
  ['constructor', 'Không xác định', false],
])('styles booking status %s based on server confirmation', async (status, label, success) => {
  setup(detailPath, vi.fn().mockResolvedValue(detail({ ...booking, status, holdExpiresAt: date,
    payment: { status: 'succeeded' } })));
  const badge = await screen.findByText(label);
  expect(badge.classList.contains('bg-green-100')).toBe(success);
  expect(badge.classList.contains('bg-slate-100')).toBe(!success);
  expect(screen.queryByText(/^Hoàn tiền:/)).toBeNull();
  expect(Boolean(screen.queryByText('Giữ chỗ đến'))).toBe(status === 'pending');
  if (status === 'pending') expect(screen.getByText('00:15 · 7/12/2026')).toBeTruthy();
});

it.each([
  ['refund_pending', 'Đang chờ hoàn tiền'],
  ['refunded', 'Đã hoàn tiền'],
])('shows a refund note and neutral booking badge for %s', async (confirmationStatus, label) => {
  setup(detailPath, vi.fn().mockResolvedValue(detail({ ...booking, confirmationStatus })));
  expect(await screen.findByText(label)).toBeTruthy();
  expect(screen.getByText('Hoàn tiền: ' + label + '.')).toBeTruthy();
  expect(screen.getByText('Đã xác nhận').classList.contains('bg-green-100')).toBe(false);
});

it.each([
  [listPath, (referenceCode) => list([{ ...booking, referenceCode }])],
  [detailPath, (referenceCode) => detail({ ...booking, referenceCode })],
])('isolates cached booking data by user at %s', async (path, response) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const fetch = vi.fn(async (_url, { headers }) => response(
    headers.Authorization === 'Bearer first-token' ? 'FIRST' : 'SECOND',
  ));
  const first = setup(path, fetch, client);
  await screen.findByRole('heading', { name: 'FIRST' });
  first.unmount();
  useAuth.mockReturnValue({ user: { id: 'second', role: 'customer' }, token: 'second-token' });
  setup(path, fetch, client);
  expect(screen.queryByRole('heading', { name: 'FIRST' })).toBeNull();
  await screen.findByRole('heading', { name: 'SECOND' });
  expect(fetch).toHaveBeenCalledTimes(2);
});

const cancellable = { ...booking, bookingId: '33333333-3333-4333-8333-333333333333',
  tickets: { count: 1, byStatus: { valid: 1, used: 0, cancelled: 0 } } };
const cancelUrl = '/api/v1/bookings/33333333-3333-4333-8333-333333333333/cancel';
const cancelResponse = (status, data) => ({ ok: true, status, json: async () => ({ data }) });
const cancellationFailure = (status, code) => ({ ok: false, status, json: async () => ({ error: { code } }) });

async function openCancellation(fetch) {
  const context = setup(detailPath, fetch);
  await context.user.click(await screen.findByRole('button', { name: 'Hủy đặt vé' }));
  expect(screen.getByRole('dialog', { name: 'Xác nhận hủy đặt vé' })).toBeTruthy();
  return context;
}

it.each([
  ['confirmed with unused tickets', cancellable, 'customer', true],
  ['pending', { ...cancellable, status: 'pending' }, 'customer', false],
  ['cancelled', { ...cancellable, status: 'cancelled' }, 'customer', false],
  ['used ticket', { ...cancellable, tickets: { byStatus: { used: 1, cancelled: 0 } } }, 'customer', false],
  ['cancelled ticket', { ...cancellable, tickets: { byStatus: { used: 0, cancelled: 1 } } }, 'customer', false],
  ['missing ticket status', { ...cancellable, tickets: undefined }, 'customer', false],
  ['missing booking id', { ...cancellable, bookingId: undefined }, 'customer', false],
  ['refund pending', { ...cancellable, confirmationStatus: 'refund_pending' }, 'customer', false],
  ['refunded', { ...cancellable, payment: { status: 'refunded' } }, 'customer', false],
  ['other role', cancellable, 'admin', false],
])('shows cancellation eligibility for %s', async (_label, value, role, shown) => {
  useAuth.mockReturnValue({ user: { id: 'first', role }, token: 'first-token' });
  setup(detailPath, vi.fn().mockResolvedValue(detail(value)));
  await screen.findByRole('heading', { name: 'ABC123' });
  expect(Boolean(screen.queryByRole('button', { name: 'Hủy đặt vé' }))).toBe(shown);
});

it.each([
  ['preparing', false, true],
  ['refund_pending', false, true],
  ['refunded', false, true],
  ['failed', true, false],
  ['completed', true, false],
  [undefined, true, false],
])('after a reload the server cancellation intent %s decides the cancel action and the pending note', async (intent, shown, pendingNote) => {
  const value = { ...cancellable, cancellation: intent ? { status: intent } : null };
  setup(detailPath, vi.fn().mockResolvedValue(detail(value)));
  await screen.findByRole('heading', { name: 'ABC123' });
  expect(Boolean(screen.queryByRole('button', { name: 'Hủy đặt vé' }))).toBe(shown);
  expect(Boolean(screen.queryByText('Đã gửi yêu cầu hủy, đang chờ hoàn tiền.'))).toBe(pendingNote);
});

it('does not show the pending note once the booking itself is cancelled', async () => {
  const value = { ...cancellable, status: 'cancelled', cancellation: { status: 'completed' } };
  setup(detailPath, vi.fn().mockResolvedValue(detail(value)));
  await screen.findByRole('heading', { name: 'ABC123' });
  expect(screen.queryByText('Đã gửi yêu cầu hủy, đang chờ hoàn tiền.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hủy đặt vé' })).toBeNull();
});

it('confirms a 200 cancellation and refund with the customer token and refreshes booking', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(detail(cancellable))
    .mockResolvedValueOnce(cancelResponse(200, { status: 'cancelled', paymentStatus: 'refunded' }))
    .mockResolvedValueOnce(detail({ ...cancellable, status: 'cancelled' }));
  const { user } = await openCancellation(fetch);
  await user.click(button('Xác nhận hủy'));
  expect(await screen.findByText('Đã hủy đặt vé và hoàn tiền.')).toBeTruthy();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls[1][0]).toBe(cancelUrl);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer first-token' } });
  expect(screen.queryByRole('button', { name: 'Hủy đặt vé' })).toBeNull();
});

it('reports a 202 as pending and refreshes the server state without success wording', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(detail(cancellable))
    .mockResolvedValueOnce(cancelResponse(202, { cancellationStatus: 'refund_pending' }))
    .mockResolvedValueOnce(detail({ ...cancellable, confirmationStatus: 'refund_pending' }));
  const { user } = await openCancellation(fetch);
  await user.click(button('Xác nhận hủy'));
  expect(await screen.findByText('Đã gửi yêu cầu hủy, đang chờ hoàn tiền.')).toBeTruthy();
  expect(await screen.findByText('Hoàn tiền: Đang chờ hoàn tiền.')).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(screen.queryByText('Đã hủy đặt vé và hoàn tiền.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hủy đặt vé' })).toBeNull();
});

it.each([
  [422, 'CANCELLATION_TOO_CLOSE', 'Chỉ có thể hủy trước giờ chiếu ít nhất 120 phút.'],
  [409, 'ALREADY_CANCELLED', 'Booking đã được hủy.'],
  [409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được sử dụng, không thể hủy.'],
  [409, 'CANCELLATION_IN_PROGRESS', 'Yêu cầu hủy đang được xử lý. Vui lòng thử lại sau.'],
  [422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối. Booking vẫn còn hiệu lực.'],
  [401, 'UNAUTHORIZED', 'Vui lòng đăng nhập lại để hủy đặt vé.'],
  [403, 'INVALID_BOOKING_ACCESS', 'Bạn không có quyền hủy booking này.'],
  [404, 'BOOKING_NOT_FOUND', 'Không tìm thấy đơn đặt vé.'],
])('shows cancellation error %s %s without success', async (status, code, expected) => {
  const fetch = vi.fn().mockResolvedValueOnce(detail(cancellable)).mockResolvedValueOnce(cancellationFailure(status, code));
  const { user } = await openCancellation(fetch);
  await user.click(button('Xác nhận hủy'));
  expect((await screen.findByRole('alert')).textContent).toBe(expected);
  expect(screen.queryByText('Đã hủy đặt vé và hoàn tiền.')).toBeNull();
  expect(screen.queryByText('Đã gửi yêu cầu hủy, đang chờ hoàn tiền.')).toBeNull();
});

it('prevents duplicate submission while cancellation is in flight', async () => {
  let finish;
  const fetch = vi.fn().mockResolvedValueOnce(detail(cancellable))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(detail({ ...cancellable, status: 'cancelled' }));
  const { user } = await openCancellation(fetch);
  await user.dblClick(button('Xác nhận hủy'));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(button('Đang xử lý...').disabled).toBe(true);
  expect(button('Quay lại').disabled).toBe(true);
  finish(cancelResponse(200, { status: 'cancelled', paymentStatus: 'refunded' }));
  expect(await screen.findByText('Đã hủy đặt vé và hoàn tiền.')).toBeTruthy();
});

it('sends one cancellation request for two confirm clicks before the pending state renders', async () => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const fetch = vi.fn((url) => {
    if (url === cancelUrl) return pending;
    return Promise.resolve(detail(cancellable));
  });
  await openCancellation(fetch);
  const confirm = button('Xác nhận hủy');
  act(() => {
    fireEvent.click(confirm);
    fireEvent.click(confirm);
  });
  expect(fetch.mock.calls.filter(([url]) => url === cancelUrl)).toHaveLength(1);
  finish(cancelResponse(200, { status: 'cancelled', paymentStatus: 'refunded' }));
  expect(await screen.findByText('Đã hủy đặt vé và hoàn tiền.')).toBeTruthy();
});

it('does not claim success for an unexpected successful response', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(detail(cancellable)).mockResolvedValueOnce(cancelResponse(200, {}));
  const { user } = await openCancellation(fetch);
  await user.click(button('Xác nhận hủy'));
  expect((await screen.findByRole('alert')).textContent).toContain('Không thể xác định kết quả hủy');
  expect(screen.queryByText('Đã hủy đặt vé và hoàn tiền.')).toBeNull();
});
