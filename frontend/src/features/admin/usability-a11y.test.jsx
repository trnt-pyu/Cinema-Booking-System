// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminCombosPage } from './AdminCombosPage.jsx';
import { PublicLayout } from '../../layouts/PublicLayout.jsx';
import { TicketDetailPage } from '../tickets/TicketDetailPage.jsx';
import { TicketSessionProvider, useTicketSession } from '../tickets/TicketSession.jsx';
import { AuthProvider } from '../auth/AuthProvider.jsx';
import { ErrorState } from '../../components/common/ErrorState.jsx';
import { useEffect } from 'react';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function SeededTicketDetail() {
  const { setVerifiedData } = useTicketSession();
  useEffect(() => {
    setVerifiedData({
      booking: { referenceCode: 'BK-A11Y-1' },
      emailSent: true,
      tickets: [{
        ticketId: 't-a11y',
        movieTitle: 'Interstellar',
        cinemaName: 'CGV',
        roomName: 'Room 1',
        startsAt: '2026-12-20T12:00:00.000Z',
        seatLabel: 'C5',
        status: 'valid',
        qrDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      }],
    });
  }, [setVerifiedData]);
  return <TicketDetailPage />;
}

describe('B-11 Usability, CLS & WCAG AA contrast regressions', () => {
  it('renders AdminCombosPage thumbnails with lazy loading, async decoding, and explicit 40x40 dimensions to prevent CLS', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{
          productId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
          name: 'Combo Bắp Lớn',
          priceVnd: 89000,
          imageUrl: 'https://cdn.example.com/popcorn.jpg',
          description: 'Bắp + nước',
          isActive: true,
          usedInBookings: 0,
        }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
    }));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AdminCombosPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const img = await screen.findByAltText('Combo Bắp Lớn');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(img.getAttribute('width')).toBe('40');
    expect(img.getAttribute('height')).toBe('40');
  });

  it('uses WCAG AA contrast (text-slate-300 on dark footer, text-slate-600 on light ticket note)', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route element={<PublicLayout />}>
                <Route path="/" element={<div>Home</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const footer = container.querySelector('footer');
    expect(footer.className).toContain('text-slate-300');
    expect(footer.className).not.toContain('text-slate-400');

    cleanup();
    render(
      <TicketSessionProvider>
        <MemoryRouter>
          <SeededTicketDetail />
        </MemoryRouter>
      </TicketSessionProvider>,
    );
    const qrHint = await screen.findByText(/Xuất trình mã QR tại rạp/i);
    expect(qrHint.className).toContain('text-slate-600');
  });

  it('uses WCAG AA red-700 contrast for ErrorState body message on bg-red-50', () => {
    render(<ErrorState message="Lỗi tải dữ liệu." />);
    const msg = screen.getByText('Lỗi tải dữ liệu.');
    expect(msg.className).toContain('text-red-700');
    expect(msg.className).not.toContain('text-red-600');
  });
});
