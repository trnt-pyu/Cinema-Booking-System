// @vitest-environment jsdom
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TicketDetailPage } from './TicketDetailPage.jsx';
import { TicketSessionProvider, useTicketSession } from './TicketSession.jsx';

function SeedSession({ data }) {
  const { setVerifiedData } = useTicketSession();
  useEffect(() => setVerifiedData(data), [data, setVerifiedData]);
  return <TicketDetailPage />;
}

function renderDetail() {
  const startsAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
  const data = {
    booking: { bookingId: '11111111-1111-4111-8111-111111111111', referenceCode: 'BK-120' },
    deliveryEmail: 'guest@example.test',
    emailSent: true,
    tickets: [{
      ticketId: '22222222-2222-4222-8222-222222222222',
      seatLabel: 'A1',
      status: 'valid',
      startsAt,
      movieTitle: 'Cancellation QA',
      cinemaName: 'Cinema QA',
      roomName: 'Room 1',
      qrDataUrl: 'data:image/png;base64,AA==',
      manualCode: 'ctm_v1_0123456789abcdef0123456789abcdef',
    }],
  };
  return render(
    <MemoryRouter>
      <TicketSessionProvider>
        <SeedSession data={data} />
      </TicketSessionProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Guest cancellation UI', () => {
  it('shows policy and requests a fresh OTP before cancellation', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      json: async () => ({
        data: {
          lookupId: '33333333-3333-4333-8333-333333333333',
          expiresInSeconds: 600,
          message: 'OTP sent',
        },
      }),
    }));
    renderDetail();
    expect(await screen.findByText(/trước giờ chiếu ít nhất 120 phút/i)).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /gửi mã xác minh để hủy/i }));
    expect(await screen.findByLabelText(/mã xác minh hủy vé/i)).not.toBeNull();
  });

  it('keeps the QR while refund is pending', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({
          data: {
            lookupId: '33333333-3333-4333-8333-333333333333',
            expiresInSeconds: 600,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({
          data: {
            bookingId: '11111111-1111-4111-8111-111111111111',
            cancellationStatus: 'refund_pending',
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('confirm', vi.fn(() => true));
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: /gửi mã xác minh/i }));
    await userEvent.type(screen.getByLabelText(/mã xác minh hủy vé/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /xác nhận hủy/i }));
    expect(await screen.findByText(/hoàn tiền đang chờ xác nhận/i)).not.toBeNull();
    expect(screen.getByAltText(/mã qr cho ghế a1/i)).not.toBeNull();
  });
});
