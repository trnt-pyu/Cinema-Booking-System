// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TicketSessionProvider } from './TicketSession.jsx';
import { TicketLookupPage } from './TicketLookupPage.jsx';
import { TicketDetailPage } from './TicketDetailPage.jsx';

vi.mock('./ticket.api.js', () => ({
  requestTicketLookup: vi.fn(),
  verifyTicketLookup: vi.fn(),
}));

import { requestTicketLookup, verifyTicketLookup } from './ticket.api.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderTicketFlow(initialEntry = '/tickets') {
  return render(
    <TicketSessionProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/tickets" element={<TicketLookupPage />} />
          <Route path="/tickets/detail" element={<TicketDetailPage />} />
        </Routes>
      </MemoryRouter>
    </TicketSessionProvider>,
  );
}

describe('TicketLookupPage & TicketDetailPage RTL flows', () => {
  it('completes request -> OTP verify -> detail display and allows clearing session back to lookup', async () => {
    requestTicketLookup.mockResolvedValueOnce({
      lookupId: '11111111-1111-4111-8111-111111111111',
      message: 'Mã xác minh đã được gửi tới email.',
    });
    verifyTicketLookup.mockResolvedValueOnce({
      booking: { referenceCode: 'BK-2026-001' },
      emailSent: false,
      tickets: [
        {
          ticketId: 't1',
          movieTitle: 'Dune: Part Two',
          cinemaName: 'CGV Vincom',
          roomName: 'Phòng 1',
          startsAt: '2026-12-20T12:00:00.000Z',
          seatLabel: 'A1',
          status: 'valid',
          manualCode: ['ctm', 'v1', '0123456789abcdef'.repeat(2)].join('_'),
          qrDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        },
        {
          ticketId: 't2',
          movieTitle: 'Dune: Part Two',
          cinemaName: 'CGV Vincom',
          roomName: 'Phòng 1',
          startsAt: '2026-12-20T12:00:00.000Z',
          seatLabel: 'A2',
          status: 'used',
          manualCode: null,
          qrDataUrl: null,
        },
      ],
    });

    const user = userEvent.setup();
    renderTicketFlow('/tickets');

    await user.type(screen.getByLabelText(/Mã đặt vé/i), 'BK-2026-001');
    await user.type(screen.getByLabelText(/Email nhận vé/i), 'guest@example.com');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));

    expect((await screen.findByRole('status')).textContent).toMatch(/Mã xác minh đã được gửi/i);
    const otpInput = screen.getByLabelText(/Mã xác minh gồm 6 chữ số/i);
    const verifyBtn = screen.getByRole('button', { name: /Xác minh và xem vé/i });
    expect(verifyBtn.disabled).toBe(true);

    // Non-digits are stripped cleanly
    await user.type(otpInput, '12ab3456');
    expect(otpInput.value).toBe('123456');
    expect(verifyBtn.disabled).toBe(false);
    await user.click(verifyBtn);

    expect(await screen.findByRole('heading', { name: /^Vé điện tử$/i })).toBeTruthy();
    expect(screen.getByText(/BK-2026-001/)).toBeTruthy();
    expect(screen.getByAltText(/Mã QR cho ghế A1/i)).toBeTruthy();
    expect(screen.getByText(/Chưa gửi được email xác nhận/i)).toBeTruthy();
    expect(screen.getByText(/Không có QR khả dụng/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Xóa vé khỏi màn hình/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Tra cứu vé điện tử/i })).toBeTruthy();
    });
  });

  it('surfaces accessible server error alerts on failed lookup request and failed OTP verify, and allows resetting form', async () => {
    requestTicketLookup
      .mockRejectedValueOnce(new Error('Dịch vụ tra cứu tạm bận.'))
      .mockResolvedValueOnce({ lookupId: 'lookup-2', message: 'Đã gửi mã mới.' });
    verifyTicketLookup.mockRejectedValueOnce(new Error('Mã xác minh không hợp lệ hoặc đã hết hạn.'));

    const user = userEvent.setup();
    renderTicketFlow('/tickets');

    await user.type(screen.getByLabelText(/Mã đặt vé/i), 'BK-ERR');
    await user.type(screen.getByLabelText(/Email nhận vé/i), 'err@example.com');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    expect((await screen.findByRole('alert')).textContent).toContain('Dịch vụ tra cứu tạm bận.');

    // Retry succeeds
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh gồm 6 chữ số/i);
    await user.type(screen.getByLabelText(/Mã xác minh gồm 6 chữ số/i), '000000');
    await user.click(screen.getByRole('button', { name: /Xác minh và xem vé/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/không hợp lệ/i);

    await user.click(screen.getByRole('button', { name: /Nhập lại thông tin/i }));
    expect(screen.queryByLabelText(/Mã xác minh gồm 6 chữ số/i)).toBeNull();
  });

  it('redirects /tickets/detail to /tickets when there is no verified in-memory session', () => {
    renderTicketFlow('/tickets/detail');
    expect(screen.getByRole('heading', { name: /Tra cứu vé điện tử/i })).toBeTruthy();
  });
});
