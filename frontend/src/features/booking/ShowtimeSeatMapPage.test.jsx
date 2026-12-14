// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShowtimeSeatMapPage } from './ShowtimeSeatMapPage.jsx';
import { getShowtimeSeats } from './seat-map.api.js';

const firstShowtime = '11111111-1111-4111-8111-111111111111';
const secondShowtime = '22222222-2222-4222-8222-222222222222';
const seats = [
  { seatId: 'a', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', amountVnd: 90000, couplePairId: null },
  { seatId: 'b', rowLabel: 'B', seatNumber: 1, seatType: 'couple', status: 'available', amountVnd: 100000, couplePairId: 'c' },
  { seatId: 'c', rowLabel: 'B', seatNumber: 2, seatType: 'couple', status: 'available', amountVnd: 100000, couplePairId: 'b' },
];

function response(data) {
  return { ok: true, json: async () => ({ data }) };
}

function NavigateToSecond() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(`/booking/showtimes/${secondShowtime}/seats`)}>Đổi suất</button>;
}

function renderPage(showtimeId = firstShowtime) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/booking/showtimes/${showtimeId}/seats`]}>
        <NavigateToSecond />
        <Routes>
          <Route path="/booking/showtimes/:showtimeId/seats" element={<ShowtimeSeatMapPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ShowtimeSeatMapPage', () => {
  it('shows screening details for a direct seat link without an extra request', async () => {
    const screening = {
      id: firstShowtime, title: 'Mai', cinemaName: 'CineNova', roomName: 'Phòng 2',
      posterUrl: '/posters/b12-movie-01.svg', startsAt: '2026-12-15T12:00:00Z',
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: seats, screening }) });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Mai' })).toBeTruthy();
    expect(screen.getByText('CineNova · Phòng 2')).toBeTruthy();
    expect(screen.getByText(/19:00/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('loads the selected showtime and reconciles a couple when a refresh changes availability', async () => {
    const updated = seats.map((seat) => seat.seatId === 'c' ? { ...seat, status: 'held' } : seat);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(seats))
      .mockResolvedValueOnce(response(updated));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Ghế đôi B1/ }));
    expect(screen.getByText('B1, B2')).toBeTruthy();
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('200.000 ₫');
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/showtimes/${firstShowtime}/seats`);
    expect(fetchMock.mock.calls[0][1].cache).toBe('no-store');

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => expect(screen.getByText('Chưa chọn ghế')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Ghế đôi B1/ }).disabled).toBe(true);
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('0 ₫');
  });

  it('shows errors rather than an old or malformed snapshot and allows retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(seats))
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Not found' } }) })
      .mockResolvedValueOnce(response([{ ...seats[0], amountVnd: undefined }]))
      .mockResolvedValueOnce(response(seats));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await screen.findByRole('button', { name: /Ghế thường A1/ });
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(await screen.findByText('Suất chiếu không tồn tại hoặc không còn mở bán.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ghế thường A1/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Không thể cập nhật trạng thái ghế. Vui lòng thử lại.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ghế thường A1/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('button', { name: /Ghế thường A1/ })).toBeTruthy();
  });

  it('only shows the empty state and clears an earlier selection when seats return', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(seats))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response(seats));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Ghế thường A1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(await screen.findByText('Chưa có sơ đồ ghế')).toBeTruthy();
    expect(screen.queryByText('Sơ đồ ghế đã được cập nhật.')).toBeNull();
    expect(screen.queryByLabelText('Chú thích trạng thái ghế')).toBeNull();
    expect(screen.queryByText('Tóm tắt lựa chọn')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Làm mới' })).toBeNull();
    await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
    expect(await screen.findByRole('button', { name: /Ghế thường A1/ })).toBeTruthy();
    expect(screen.getByText('Chưa chọn ghế')).toBeTruthy();
  });

  it('disables seats without a price', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response([{ ...seats[0], amountVnd: null }])));
    renderPage();
    const seat = await screen.findByRole('button', { name: /Ghế thường A1, Chưa có giá/ });
    expect(seat.disabled).toBe(true);
  });

  it('does not retry a 400 response for an invalid route UUID', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false, status: 400,
      json: async () => ({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage('not-a-uuid');
    expect(await screen.findByText('Mã suất chiếu không hợp lệ.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toContain('/showtimes/not-a-uuid/seats');
  });

  it('shows loading while retrying an initial failure', async () => {
    let resolveRetry;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { code: 'UNAVAILABLE', message: 'Unavailable' } }) })
      .mockReturnValueOnce(new Promise((resolve) => { resolveRetry = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Đang tải sơ đồ ghế...')).toBeTruthy();
    await act(async () => { resolveRetry(response(seats)); });
    expect(await screen.findByRole('button', { name: /Ghế thường A1/ })).toBeTruthy();
  });

  it('preserves API error code and message and reports malformed error responses', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { code: 'VALIDATION_ERROR', message: 'Sai mã' } }) })
      .mockResolvedValueOnce({ ok: false, status: 502, json: async () => { throw new SyntaxError('invalid JSON'); } })
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) }));
    await expect(getShowtimeSeats(firstShowtime)).rejects.toMatchObject({
      status: 400, code: 'VALIDATION_ERROR', message: 'Sai mã',
    });
    await expect(getShowtimeSeats(firstShowtime)).rejects.toMatchObject({
      status: 502, message: 'Invalid error response (HTTP 502)',
    });
    await expect(getShowtimeSeats(firstShowtime)).rejects.toMatchObject({
      status: 503, message: 'Invalid error response (HTTP 503)',
    });
  });

  it('does not apply an old response or selection after changing showtime', async () => {
    let resolveFirst;
    const first = new Promise((resolve) => { resolveFirst = resolve; });
    const fetchMock = vi.fn((url) => (
      url.includes(firstShowtime) ? first : Promise.resolve(response([seats[0]]))
    ));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Đổi suất' }));
    expect(await screen.findByRole('button', { name: /Ghế thường A1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ghế thường A1/ }));
    expect(screen.getByText('A1')).toBeTruthy();
    await act(async () => { resolveFirst(response(seats)); });
    expect(screen.queryByRole('button', { name: /Ghế đôi B1/ })).toBeNull();
    expect(screen.getByText('A1')).toBeTruthy();
  });

  it('clears the selection when switching showtimes even if seat IDs overlap', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(seats)));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Ghế thường A1/ }));
    expect(screen.getByText('A1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đổi suất' }));
    await waitFor(() => expect(screen.getByText('Chưa chọn ghế')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Ghế thường A1/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('refreshes every 30 seconds only while focused and on return', async () => {
    vi.useFakeTimers();
    focusManager.setFocused(true);
    const fetchMock = vi.fn().mockResolvedValue(response(seats));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(29_900); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    act(() => focusManager.setFocused(false));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
