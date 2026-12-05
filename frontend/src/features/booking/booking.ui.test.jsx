// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { BookingFlowPage } from './BookingFlowPage.jsx';
import { createBooking, getProducts, getShowtimeSeats, processPayment } from './booking.api.js';

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));
vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: mockUseAuth,
}));
vi.mock('./booking.api.js', () => ({
  createBooking: vi.fn(),
  getProducts: vi.fn(),
  getShowtimeSeats: vi.fn(),
  processPayment: vi.fn(),
  getCustomerBookings: vi.fn(),
}));

const seats = [
  { seatId: 'seat-a1', seatLabel: 'A1', rowLabel: 'A', seatNumber: 1, seatType: 'couple', couplePairId: 'seat-a2', status: 'available', amountVnd: 220000 },
  { seatId: 'seat-a2', seatLabel: 'A2', rowLabel: 'A', seatNumber: 2, seatType: 'couple', couplePairId: 'seat-a1', status: 'available', amountVnd: 220000 },
  { seatId: 'seat-b1', seatLabel: 'B1', rowLabel: 'B', seatNumber: 1, seatType: 'standard', couplePairId: null, status: 'held', amountVnd: 95000 },
];

function renderFlow() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/booking/demo?showtimeId=showtime-1']}>
        <BookingFlowPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  mockUseAuth.mockReturnValue({ user: null, token: null, restoring: false });
  getShowtimeSeats.mockResolvedValue(seats);
  getProducts.mockResolvedValue([{ productId: 'combo-1', name: 'Combo bắp nước', priceVnd: 85000 }]);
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
});

describe('Booking and payment UI', () => {
  it('loads server seat states and selects a couple pair together', async () => {
    const user = userEvent.setup();
    renderFlow();

    const firstSeat = await screen.findByRole('button', { name: 'Ghế A1, available' });
    const partner = screen.getByRole('button', { name: 'Ghế A2, available' });
    expect(screen.getByRole('button', { name: 'Ghế B1, held' }).disabled).toBe(true);
    await user.click(firstSeat);
    expect(firstSeat.getAttribute('aria-pressed')).toBe('true');
    expect(partner.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/440\.000/)).toBeTruthy();
  });

  it('completes guest checkout and only shows success after confirmation', async () => {
    const user = userEvent.setup();
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Ghế A1, available' }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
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

    await user.click(await screen.findByRole('button', { name: 'Ghế A1, available' }));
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
    createBooking.mockRejectedValueOnce(Object.assign(new Error('Ghế đã được giữ hoặc đã bán.'), { status: 409 }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Ghế A1, available' }));
    await user.click(screen.getByRole('button', { name: 'Chọn combo & thông tin' }));
    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Khách');
    await user.type(screen.getByLabelText('Email'), 'guest@example.com');
    await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Giữ ghế & thanh toán' }));

    expect((await screen.findByRole('alert')).textContent).toContain('vừa được người khác giữ');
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
      restoring: false,
    });
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Ghế A1, available' }));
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

  it('restores an unexpired guest payment after a reload', async () => {
    const user = userEvent.setup();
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

    expect(await screen.findByText(/Đã khôi phục đơn BK-RESTORED/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Thanh toán giả lập' })).toBeTruthy();
    expect(createBooking).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Thanh toán thành công' }));
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({
      bookingId: 'booking-restored',
      guestCheckoutToken: 'restored-token',
    }));
  });

  it('clears an expired restored booking and requires a fresh seat selection', async () => {
    window.sessionStorage.setItem('cinema-booking-draft:showtime-1', JSON.stringify({
      booking: {
        bookingId: 'booking-expired',
        referenceCode: 'BK-EXPIRED',
        holdExpiresAt: new Date(Date.now() - 1000).toISOString(),
        guestCheckoutToken: 'expired-token',
      },
    }));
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
        referenceCode: 'BK-FAILED',
        status: 'pending',
        totalAmountVnd: 440000,
        holdExpiresAt: new Date(Date.now() + 300000).toISOString(),
        guestCheckoutToken: 'guest-token',
      },
    }));
    renderFlow();

    await user.click(await screen.findByRole('button', { name: 'Mô phỏng thất bại' }));
    expect(await screen.findByRole('heading', { name: 'Thanh toán thất bại' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Thanh toán thành công' })).toBeNull();
    expect(processPayment).toHaveBeenCalledWith(expect.objectContaining({ simulateOutcome: 'failed' }));
  });
});
