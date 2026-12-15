// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { BookingFlowPage, ComboPhoto } from './BookingFlowPage.jsx';
import { createBooking, getProducts, getShowtimeSeats, processPayment } from './checkout.api.js';

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));
vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: mockUseAuth,
}));
vi.mock('./checkout.api.js', () => ({
  createBooking: vi.fn(),
  getProducts: vi.fn(),
  getShowtimeSeats: vi.fn(),
  processPayment: vi.fn(),
}));

const seats = [
  { seatId: 'seat-a1', seatLabel: 'A1', rowLabel: 'A', seatNumber: 1, seatType: 'couple', couplePairId: 'seat-a2', status: 'available', amountVnd: 220000 },
  { seatId: 'seat-a2', seatLabel: 'A2', rowLabel: 'A', seatNumber: 2, seatType: 'couple', couplePairId: 'seat-a1', status: 'available', amountVnd: 220000 },
  { seatId: 'seat-b1', seatLabel: 'B1', rowLabel: 'B', seatNumber: 1, seatType: 'standard', couplePairId: null, status: 'held', amountVnd: 95000 },
];

function renderFlow(path = '/booking/checkout?showtimeId=showtime-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const content = (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <BookingFlowPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(content);
  return {
    ...view,
    client,
    rerenderFlow: () => view.rerender(content),
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  mockUseAuth.mockReturnValue({ user: null, token: null, status: 'guest' });
  getShowtimeSeats.mockResolvedValue({ seats });
  getProducts.mockResolvedValue([{ productId: 'combo-1', name: 'Combo bắp nước', priceVnd: 85000, imageUrl: '/combos/7234394.jpg', description: '1 bắp và 2 nước' }]);
  createBooking.mockResolvedValue({
    bookingId: 'booking-1',
    referenceCode: 'BK-0001',
    status: 'pending',
    totalAmountVnd: 525000,
    holdExpiresAt: new Date(Date.now() + 600000).toISOString(),
    holdRemainingSeconds: 600,
    guestCheckoutToken: 'guest-token',
  });
  processPayment.mockResolvedValue({
    bookingId: 'booking-1',
    status: 'succeeded',
    confirmationStatus: 'completed',
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('Booking and payment UI', () => {
  it('loads server seat states and selects a couple pair together', async () => {
    const user = userEvent.setup();
    renderFlow();

    const firstSeat = await screen.findByRole('button', { name: /Ghế đôi A1, cặp với A2, Còn trống/ });
    const partner = screen.getByRole('button', { name: /Ghế đôi A2, cặp với A1, Còn trống/ });
    expect(screen.getByRole('button', { name: /Ghế thường B1, Đang được giữ/ }).disabled).toBe(true);
    await user.click(firstSeat);
    expect(firstSeat.getAttribute('aria-pressed')).toBe('true');
    expect(partner.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/440\.000/)).toBeTruthy();
  });

  it('completes guest checkout and only shows success after confirmation', async () => {
    const user = userEvent.setup();
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    const photo = await screen.findByRole('img', { name: 'Combo bắp nước' });
    expect(photo.getAttribute('src')).toBe('/combos/7234394.jpg');
    expect(screen.getByText('Hình minh họa')).toBeTruthy();
    expect(screen.getByText('1 bắp và 2 nước')).toBeTruthy();
    fireEvent.error(photo);
    expect(screen.queryByRole('img', { name: 'Combo bắp nước' })).toBeNull();
    expect(screen.queryByText('Hình minh họa')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Tăng Combo bắp nước' }));
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await waitFor(() => expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({
      seatIds: ['seat-a1', 'seat-a2'],
      guestInfo: { fullName: 'Nguyễn Khách', email: 'guest@example.com', phone: '0901234567' },
      combos: [{ productId: 'combo-1', quantity: 1 }],
    }), null, expect.stringMatching(/^[0-9a-f-]{36}$/i)));
    await screen.findByRole('button', { name: 'Thanh toán thành công' });
    expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Thanh toán thành công' }));

    expect(await screen.findByRole('heading', { name: 'Booking đã được xác nhận' })).toBeTruthy();
    expect(screen.getByText('BK-0001')).toBeTruthy();
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({
      bookingId: 'booking-1',
      guestCheckoutToken: 'guest-token',
      simulateOutcome: 'succeeded',
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/i),
    }));
  });


  it('keeps the original payment outcome and idempotency key while Core confirmation is pending', async () => {
    const user = userEvent.setup();
    processPayment
      .mockResolvedValueOnce({
        bookingId: 'booking-1',
        status: 'succeeded',
        confirmationStatus: 'pending',
      })
      .mockResolvedValueOnce({
        bookingId: 'booking-1',
        status: 'succeeded',
        confirmationStatus: 'completed',
      });
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await user.click(await screen.findByRole('button', { name: 'Thanh toán thành công' }));
    expect((await screen.findByRole('alert')).textContent).toContain('đang chờ Core xác nhận');
    expect(screen.queryByRole('heading', { name: 'Booking đã được xác nhận' })).toBeNull();
    const retry = await screen.findByRole('button', { name: 'Kiểm tra trạng thái thanh toán' });
    await user.click(retry);

    expect(await screen.findByRole('heading', { name: 'Booking đã được xác nhận' })).toBeTruthy();
    expect(processPayment).toHaveBeenCalledTimes(2);
    expect(processPayment.mock.calls[0][0].simulateOutcome).toBe('succeeded');
    expect(processPayment.mock.calls[1][0].simulateOutcome).toBe('succeeded');
    expect(processPayment.mock.calls[1][0].idempotencyKey).toBe(processPayment.mock.calls[0][0].idempotencyKey);
  });

  it('surfaces seat conflicts and refreshes availability', async () => {
    const user = userEvent.setup();
    createBooking.mockRejectedValueOnce(Object.assign(new Error('Ghế đã được giữ hoặc đã bán.'), {
      status: 409,
      code: 'SEAT_ALREADY_HELD',
    }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    expect((await screen.findByRole('alert')).textContent).toContain('vừa được người khác giữ');
  });

  it('preserves the request and idempotency key for non-seat 409 errors', async () => {
    const user = userEvent.setup();
    createBooking
      .mockRejectedValueOnce(Object.assign(new Error('Suất chiếu không mở để đặt vé.'), {
        status: 409,
        code: 'SHOWTIME_NOT_OPEN',
      }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Suất chiếu không mở để đặt vé.');
    expect(screen.getByRole('heading', { name: 'Bắp nước & combo' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await waitFor(() => expect(createBooking).toHaveBeenCalledTimes(2));
    expect(createBooking.mock.calls[1][2]).toBe(createBooking.mock.calls[0][2]);
    expect(screen.getByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();
  });

  it('resets the booking idempotency key after a terminal idempotency conflict', async () => {
    const user = userEvent.setup();
    createBooking
      .mockRejectedValueOnce(Object.assign(new Error('Idempotency-Key đã gắn với payload khác.'), {
        status: 409,
        code: 'IDEMPOTENCY_CONFLICT',
      }))
      .mockResolvedValueOnce({
        bookingId: 'booking-restarted',
        referenceCode: 'BK-RESTARTED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 600000).toISOString(),
        holdRemainingSeconds: 600,
        guestCheckoutToken: 'guest-token',
      });
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));
    expect((await screen.findByRole('alert')).textContent).toContain('payload khác');

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await waitFor(() => expect(createBooking).toHaveBeenCalledTimes(2));
    expect(createBooking.mock.calls[1][2]).not.toBe(createBooking.mock.calls[0][2]);
  });

  it('resets the Guest request key when contact fields change after a retryable 409', async () => {
    const user = userEvent.setup();
    createBooking.mockRejectedValueOnce(Object.assign(new Error('Suất chiếu không mở để đặt vé.'), {
      status: 409,
      code: 'SHOWTIME_NOT_OPEN',
    }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));
    await screen.findByRole('alert');
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'changed@example.com');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await waitFor(() => expect(createBooking).toHaveBeenCalledTimes(2));
    expect(createBooking.mock.calls[1][2]).not.toBe(createBooking.mock.calls[0][2]);
  });

  it('checks out a customer with the bearer token and without guest fields', async () => {
    const user = userEvent.setup();
    createBooking.mockResolvedValueOnce({
      bookingId: 'booking-customer',
      referenceCode: 'BK-CUSTOMER',
      status: 'pending',
      totalAmountVnd: 440000,
      holdExpiresAt: new Date(Date.now() + 600000).toISOString(),
      holdRemainingSeconds: 600,
      guestCheckoutToken: null,
    });
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    expect(await screen.findByText('Combo bắp nước')).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    await waitFor(() => expect(createBooking).toHaveBeenCalledWith(
      expect.not.objectContaining({ guestInfo: expect.anything() }),
      'customer-token',
      expect.stringMatching(/^[0-9a-f-]{36}$/i),
    ));
    await user.click(await screen.findByRole('button', { name: 'Thanh toán thành công' }));
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({
      token: 'customer-token',
      guestCheckoutToken: null,
    }));
  });

  it('replays a Customer booking request with its persisted key after a lost response', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    createBooking.mockResolvedValueOnce({
      bookingId: 'booking-recovered',
      referenceCode: 'BK-RECOVERED',
      status: 'pending',
      totalAmountVnd: 440000,
      holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
      holdRemainingSeconds: 300,
      guestCheckoutToken: null,
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      customerUserId: 'customer-1',
      selectedSeatIds: ['seat-a1', 'seat-a2'],
      combos: { 'combo-1': 1 },
      bookingIdempotencyKey: '44444444-4444-4444-8444-444444444444',
    }));

    renderFlow('/booking/checkout?showtimeId=showtime-1&seatIds=00000000-0000-4000-8000-000000000001');

    await waitFor(() => expect(createBooking).toHaveBeenCalledWith(
      {
        showtimeId: 'showtime-1',
        seatIds: ['seat-a1', 'seat-a2'],
        combos: [{ productId: 'combo-1', quantity: 1 }],
      },
      'customer-token',
      '44444444-4444-4444-8444-444444444444',
    ));
    expect(await screen.findByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();
  });

  it('waits for delayed Customer auth restoration before reconciling a lost booking request', async () => {
    let auth = { user: null, token: null, status: 'restoring' };
    mockUseAuth.mockImplementation(() => auth);
    createBooking.mockResolvedValueOnce({
      bookingId: 'booking-restored-after-auth',
      referenceCode: 'BK-AUTH-RESTORED',
      status: 'pending',
      totalAmountVnd: 440000,
      holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
      holdRemainingSeconds: 300,
      guestCheckoutToken: null,
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      customerUserId: 'customer-1',
      selectedSeatIds: ['seat-a1', 'seat-a2'],
      combos: {},
      bookingIdempotencyKey: '44444444-4444-4444-8444-444444444444',
    }));

    const view = renderFlow();
    expect(await screen.findByText('Đang khôi phục phiên Customer...')).toBeTruthy();
    expect(createBooking).not.toHaveBeenCalled();

    auth = {
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
      status: 'authenticated',
    };
    view.rerenderFlow();

    await waitFor(() => expect(createBooking).toHaveBeenCalledWith(
      {
        showtimeId: 'showtime-1',
        seatIds: ['seat-a1', 'seat-a2'],
        combos: [],
      },
      'customer-token',
      '44444444-4444-4444-8444-444444444444',
    ));
    expect(await screen.findByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();
  });

  it('shows a recovery loading state instead of a zero-value checkout while seat data is unavailable', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
      status: 'authenticated',
    });
    getShowtimeSeats.mockImplementation(() => new Promise(() => {}));
    createBooking.mockImplementation(() => new Promise(() => {}));
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      customerUserId: 'customer-1',
      selectedSeatIds: ['seat-a1', 'seat-a2'],
      combos: {},
      bookingIdempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    }));

    renderFlow();

    expect(await screen.findByText('Đang khôi phục ghế đã chọn...')).toBeTruthy();
    expect(screen.queryByText('Vé (0)')).toBeNull();
    expect(screen.queryByText('0 ₫')).toBeNull();
  });

  it('allows a Guest to continue a stale Customer seat-only draft without private booking metadata', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      customerUserId: 'customer-1',
      selectedSeatIds: ['seat-a1', 'seat-a2'],
      combos: {},
    }));

    renderFlow();

    expect(await screen.findByRole('button', { name: 'Chọn combo & thông tin' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Xác minh tài khoản để tiếp tục thanh toán' })).toBeNull();
    await waitFor(() => {
      const draft = JSON.parse(window.sessionStorage.getItem('cinema-booking-draft:showtime-1'));
      expect(draft.customerUserId).toBeUndefined();
    });
  });

  it('reconciles an entire couple pair when either seat is no longer available', async () => {
    const user = userEvent.setup();
    const view = renderFlow();
    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));

    const updated = seats.map((seat) => seat.seatId === 'seat-a2'
      ? { ...seat, status: 'held' }
      : seat);
    act(() => view.client.setQueryData(['showtime-seats', 'showtime-1'], { seats: updated }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ghế đôi A1/ }).getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByRole('button', { name: /Ghế đôi A2/ }).getAttribute('aria-pressed')).toBe('false');
    });
    expect(screen.getByText('Chưa chọn ghế')).toBeTruthy();
  });

  it('drops a partial couple selection restored from an invalid client draft', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      selectedSeatIds: ['seat-a1'],
      combos: {},
    }));

    renderFlow();

    await waitFor(() => expect(screen.getByText('Chưa chọn ghế')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Ghế đôi A1/ }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: /Ghế đôi A2/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('does not restore a legacy Guest payment capability from browser storage', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-restored',
        referenceCode: 'BK-RESTORED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: 'restored-token',
      },
    }));
    renderFlow();

    expect((await screen.findByRole('alert')).textContent).toContain('Phiên thanh toán Guest không thể khôi phục');
    expect(screen.queryByRole('heading', { name: 'Thanh toán giả lập' })).toBeNull();
    expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull();
    expect(createBooking).not.toHaveBeenCalled();
    expect(processPayment).not.toHaveBeenCalled();
  });

  it('restores Customer payment using the same key without persisting an access token', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-restored',
        customerUserId: 'customer-1',
        referenceCode: 'BK-RESTORED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
        paymentIdempotencyKey: '33333333-3333-4333-8333-333333333333',
      },
    }));
    renderFlow();

    expect(await screen.findByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();
    expect(screen.getByText('BK-RESTORED')).toBeTruthy();
    expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).not.toContain('customer-token');
    await user.click(screen.getByRole('button', { name: 'Thanh toán thành công' }));
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({
      bookingId: 'booking-restored',
      token: 'customer-token',
      guestCheckoutToken: null,
      idempotencyKey: '33333333-3333-4333-8333-333333333333',
    }));
  });

  it('waits for the shared auth flow before resuming a restored Customer payment', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-auth-required',
        customerUserId: 'customer-1',
        referenceCode: 'BK-AUTH',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
        paymentIdempotencyKey: '55555555-5555-4555-8555-555555555555',
      },
    }));

    renderFlow();

    expect(await screen.findByRole('heading', { name: 'Xác minh tài khoản để tiếp tục thanh toán' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Đăng nhập để tiếp tục' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Thanh toán giả lập' })).toBeNull();
    expect(screen.queryByText('BK-AUTH')).toBeNull();
    expect(screen.queryByText('440.000')).toBeNull();
    expect(processPayment).not.toHaveBeenCalled();
  });

  it('keeps restored Customer metadata hidden while the shared auth lifecycle is restoring', async () => {
    mockUseAuth.mockReturnValue({ user: null, token: null, status: 'restoring' });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-restoring',
        customerUserId: 'customer-1',
        referenceCode: 'BK-RESTORING',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
        paymentIdempotencyKey: '77777777-7777-4777-8777-777777777777',
      },
    }));

    renderFlow();

    expect(await screen.findByText('Đang khôi phục phiên Customer...')).toBeTruthy();
    expect(screen.queryByText('BK-RESTORING')).toBeNull();
    expect(screen.queryByText('440.000')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Đăng nhập để tiếp tục' })).toBeNull();
    expect(processPayment).not.toHaveBeenCalled();
  });

  it('clears restored Customer metadata when a different account is active', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-2', role: 'customer', email: 'other@example.com' },
      token: 'other-token',
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-private',
        customerUserId: 'customer-1',
        referenceCode: 'BK-PRIVATE',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
        paymentIdempotencyKey: '66666666-6666-4666-8666-666666666666',
      },
    }));

    renderFlow();

    expect(screen.queryByText('BK-PRIVATE')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Thanh toán giả lập' })).toBeNull();
    await waitFor(() => expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull());
    expect(await screen.findByRole('heading', { name: 'Sơ đồ ghế' })).toBeTruthy();
    expect(processPayment).not.toHaveBeenCalled();
  });

  it.each(['BOOKING_HOLD_EXPIRED', 'SEAT_HOLD_LOST', 'BOOKING_NOT_PENDING'])(
    'clears an unpayable booking after %s',
    async (code) => {
      const user = userEvent.setup();
      processPayment.mockRejectedValueOnce(Object.assign(new Error(`Payment rejected: ${code}`), { code }));
      mockUseAuth.mockReturnValue({
        user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
        token: 'customer-token',
      });
      window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
        booking: {
          bookingId: 'booking-unpayable',
          customerUserId: 'customer-1',
          referenceCode: 'BK-UNPAYABLE',
          status: 'pending',
          totalAmountVnd: 440000,
          holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
          guestCheckoutToken: null,
          paymentIdempotencyKey: '88888888-8888-4888-8888-888888888888',
        },
      }));
      renderFlow();

      await user.click(await screen.findByRole('button', { name: 'Thanh toán thành công' }));
      expect(await screen.findByRole('heading', { name: 'Sơ đồ ghế' })).toBeTruthy();
      expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull();
      expect(screen.queryByText('BK-UNPAYABLE')).toBeNull();
    },
  );

  it('returns to seat selection when the hold timer expires before payment', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-timer',
        customerUserId: 'customer-1',
        referenceCode: 'BK-TIMER',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 100).toISOString(),
        guestCheckoutToken: null,
        paymentIdempotencyKey: '99999999-9999-4999-8999-999999999999',
      },
    }));
    renderFlow();
    expect(await screen.findByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();

    expect(await screen.findByRole('heading', { name: 'Sơ đồ ghế' }, { timeout: 2000 })).toBeTruthy();
    expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull();
  });

  it('validates Guest contact fields before creating a booking', async () => {
    const user = userEvent.setup();
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.click(await screen.findByRole('button', { name: 'Giữ ghế & thanh toán' }));

    expect(await screen.findByText('Họ tên phải có ít nhất 2 ký tự.')).toBeTruthy();
    expect(screen.getByText('Email không hợp lệ.')).toBeTruthy();
    expect(screen.getByText('Số điện thoại không hợp lệ.')).toBeTruthy();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('rejects Guest contact fields longer than the backend contract', async () => {
    const user = userEvent.setup();
    renderFlow();

    await user.click(await screen.findByRole('button', { name: /Ghế đôi A1/ }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    fireEvent.change(await screen.findByLabelText('Họ và tên'), { target: { value: 'A'.repeat(256) } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: `${'a'.repeat(250)}@test.vn` } });
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    expect(await screen.findByText('Họ tên tối đa 255 ký tự.')).toBeTruthy();
    expect(screen.getByText('Email tối đa 255 ký tự.')).toBeTruthy();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('clears an expired restored booking and requires a fresh seat selection', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-expired',
        customerUserId: 'customer-1',
        referenceCode: 'BK-EXPIRED',
        holdExpiresAt: new Date(Date.now() - 1000).toISOString(),
        guestCheckoutToken: null,
      },
    }));
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    renderFlow();

    expect((await screen.findByRole('alert')).textContent).toContain('đã hết hạn khi bạn tải lại trang');
    expect(screen.queryByRole('heading', { name: 'Thanh toán giả lập' })).toBeNull();
    expect(window.sessionStorage.getItem('cinema-booking-draft:showtime-1')).toBeNull();
  });

  it('never presents a failed backend payment as successful', async () => {
    const user = userEvent.setup();
    processPayment.mockResolvedValueOnce({
      bookingId: 'booking-1',
      status: 'failed',
      confirmationStatus: 'completed',
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-1',
        customerUserId: 'customer-1',
        referenceCode: 'BK-FAILED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
      },
    }));
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Mô phỏng thất bại' }));
    expect(await screen.findByRole('heading', { name: 'Thanh toán thất bại' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Thanh toán thành công' })).toBeNull();
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({ simulateOutcome: 'failed' }));
  });

  it('renders a refunded payment as a terminal refunded state', async () => {
    const user = userEvent.setup();
    processPayment.mockResolvedValueOnce({
      bookingId: 'booking-refunded',
      status: 'refunded',
      confirmationStatus: 'completed',
    });
    mockUseAuth.mockReturnValue({
      user: { id: 'customer-1', role: 'customer', email: 'member@example.com' },
      token: 'customer-token',
    });
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-refunded',
        customerUserId: 'customer-1',
        referenceCode: 'BK-REFUNDED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: null,
      },
    }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Thanh toán thành công' }));
    expect(await screen.findByRole('heading', { name: 'Giao dịch đã được hoàn tiền' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Booking đã được xác nhận' })).toBeNull();
  });
});

it('shows real components, isolates failed images and keeps the operator photo', () => {
  const product = { productId: '64d2518a-6842-56cc-bb27-e6032007d533', imageUrl: '/combos/6176530.jpg', name: 'Trà đào' };
  const { container, rerender } = render(<ComboPhoto product={product} />);
  expect(screen.getByRole('img', { name: product.name }).getAttribute('src')).toBe('/combos/33573170.jpg');
  const detail = container.querySelector('img[alt=""]');
  expect(detail.getAttribute('src')).toBe('/combos/1230988.jpg');
  fireEvent.error(detail);
  expect(container.querySelectorAll('img')).toHaveLength(1);
  rerender(<ComboPhoto product={{ ...product, imageUrl: '/operator.jpg' }} />);
  expect(screen.getByRole('img').getAttribute('src')).toBe('/operator.jpg');
  expect(container.querySelectorAll('img')).toHaveLength(1);
});
