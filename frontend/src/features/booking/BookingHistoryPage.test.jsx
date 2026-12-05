// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { BookingHistoryPage } from './BookingHistoryPage.jsx';
import { getCustomerBookings } from './booking.api.js';

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: mockUseAuth }));
vi.mock('./booking.api.js', () => ({ getCustomerBookings: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('loads the Customer-owned booking history page by page', async () => {
  const user = userEvent.setup();
  mockUseAuth.mockReturnValue({
    user: { id: 'customer-1', role: 'customer' },
    token: 'customer-token',
  });
  getCustomerBookings.mockImplementation(async (_token, { page }) => ({
    data: [{
      bookingId: `booking-${page}`,
      referenceCode: `REF-${page}`,
      status: 'confirmed',
      totalAmountVnd: 85000,
      startsAt: '2026-12-01T10:00:00.000Z',
      movieTitle: `Movie ${page}`,
      cinemaName: 'Cinema',
      roomName: 'Room 1',
      seats: ['A1'],
    }],
    pagination: { page, limit: 10, total: 11, totalPages: 2 },
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><BookingHistoryPage /></MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('heading', { name: 'Movie 1' })).toBeTruthy();
  expect(getCustomerBookings).toHaveBeenCalledWith('customer-token', { page: 1, limit: 10 });
  await user.click(screen.getByRole('button', { name: 'Trang sau' }));

  expect(await screen.findByRole('heading', { name: 'Movie 2' })).toBeTruthy();
  await waitFor(() => expect(getCustomerBookings).toHaveBeenCalledWith('customer-token', { page: 2, limit: 10 }));
  expect(screen.getByText('Trang 2 / 2')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Trang sau' }).disabled).toBe(true);
});
