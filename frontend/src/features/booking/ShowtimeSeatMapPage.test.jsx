// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShowtimeSeatMapPage } from './ShowtimeSeatMapPage.jsx';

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

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/booking/showtimes/${firstShowtime}/seats`]}>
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
      .mockResolvedValueOnce({ ok: false, status: 404 })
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
