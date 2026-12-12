import { Link, Navigate } from 'react-router';
import { useState } from 'react';
import { useTicketSession } from './TicketSession.jsx';
import { requestTicketLookup } from './ticket.api.js';
import { cancelGuestBooking } from '../booking/booking.api.js';

const formatDate = (date) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(date));

export function TicketDetailPage() {
  const { verifiedData, setVerifiedData } = useTicketSession();
  const [otpFlow, setOtpFlow] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cancellation, setCancellation] = useState('');
  if (!verifiedData) return <Navigate to="/tickets" replace />;
  const tickets = verifiedData.tickets || [];
  const canCancel = tickets.length > 0
    && tickets.every((ticket) => ticket.status === 'valid')
    && new Date(tickets[0].startsAt).getTime() - Date.now() >= 120 * 60 * 1000;

  async function requestCancellation() {
    setBusy(true); setError(''); setCancellation('');
    try {
      const lookup = await requestTicketLookup({
        referenceCode: verifiedData.booking.referenceCode,
        email: verifiedData.deliveryEmail,
      });
      setOtpFlow(lookup);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelBooking(event) {
    event.preventDefault();
    if (!globalThis.confirm('Xác nhận hủy toàn bộ booking và hoàn 100% số tiền?')) return;
    setBusy(true); setError('');
    try {
      const response = await cancelGuestBooking(
        verifiedData.booking.bookingId,
        otpFlow.lookupId,
        code,
      );
      if (response.status === 202) {
        setCancellation('Hoàn tiền đang chờ xác nhận. Vé vẫn được giữ cho đến khi máy chủ xác nhận.');
      } else {
        setCancellation('Đã hủy vé và xác nhận hoàn tiền thành công.');
        setVerifiedData({
          ...verifiedData,
          tickets: tickets.map((ticket) => ({
            ...ticket,
            status: 'cancelled',
            qrDataUrl: null,
            manualCode: null,
          })),
        });
      }
      setOtpFlow(null);
      setCode('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Vé điện tử</h1>
          <p className="mt-1 text-slate-600">Mã đặt vé: <strong>{verifiedData.booking.referenceCode}</strong></p>
        </div>
        <button type="button" className="rounded-lg border px-4 py-2 text-sm hover:bg-slate-100"
          onClick={() => setVerifiedData(null)}>Xóa vé khỏi màn hình</button>
      </div>
      {!verifiedData.emailSent && (
        <p role="status" className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-lg">
          Chưa gửi được email xác nhận. Bạn vẫn có thể sử dụng QR đang hiển thị. Hãy lưu vé trước khi đóng trang.
        </p>
      )}
      {!tickets.length && <p className="bg-white rounded-xl p-8 text-center">Không có vé để hiển thị.</p>}
      {canCancel && (
        <section className="rounded-xl border border-red-200 bg-white p-5">
          <h2 className="text-lg font-bold text-slate-900">Hủy booking</h2>
          <p className="mt-1 text-sm text-slate-600">Có thể hủy trước giờ chiếu ít nhất 120 phút. Toàn bộ booking sẽ được hoàn 100% chỉ sau khi Payment Service xác nhận.</p>
          {!otpFlow ? (
            <button type="button" disabled={busy} onClick={requestCancellation}
              className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Đang gửi mã...' : 'Gửi mã xác minh để hủy'}
            </button>
          ) : (
            <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={cancelBooking}>
              <label className="sr-only" htmlFor="guest-cancel-code">Mã xác minh hủy vé</label>
              <input id="guest-cancel-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                maxLength={6} inputMode="numeric" pattern="[0-9]{6}" required
                className="rounded-lg border border-slate-300 px-3 py-2" placeholder="Mã 6 chữ số" />
              <button type="submit" disabled={busy || code.length !== 6}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? 'Đang hủy...' : 'Xác nhận hủy và hoàn tiền'}
              </button>
            </form>
          )}
        </section>
      )}
      {!canCancel && tickets.some((ticket) => ticket.status === 'valid') && (
        <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">Vé hiện không đủ điều kiện hủy hoặc đã qua mốc 120 phút trước suất chiếu.</p>
      )}
      {cancellation && <p role="status" className="rounded-lg bg-blue-50 p-4 text-blue-800">{cancellation}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{error}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {tickets.map(t => (
          <article key={t.ticketId} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-xl font-bold">{t.movieTitle}</h2>
            <p className="text-sm text-slate-600">{t.cinemaName} • {t.roomName}</p>
            <p className="text-sm">Suất chiếu: {formatDate(t.startsAt)}</p>
            <p className="font-semibold">Ghế: {t.seatLabel}</p>
            <p className="text-sm">Trạng thái: <strong>{t.status === 'valid' ? 'Chưa sử dụng' : t.status === 'used' ? 'Đã sử dụng' : 'Đã hủy'}</strong></p>
            {t.status === 'valid' && t.manualCode && <p className="text-xs break-all">Mã vé nhập thủ công: <code>{t.manualCode}</code></p>}
            {t.qrDataUrl ? (
              <div className="flex flex-col items-center gap-2 border-t pt-4">
                <img src={t.qrDataUrl} alt={`Mã QR cho ghế ${t.seatLabel}`} width="240" height="240" />
                <span className="text-xs text-slate-500">Xuất trình mã QR tại rạp</span>
              </div>
            ) : <p className="text-amber-700 text-sm">Không có QR khả dụng cho vé này.</p>}
          </article>
        ))}
      </div>
      <p className="text-sm text-slate-500">Vì lý do bảo mật, mã QR và mã nhập tay chỉ được giữ trong bộ nhớ trang này. Khi tải lại trang, bạn cần tra cứu và xác minh lại.</p>
      <Link to="/tickets" className="text-blue-700 underline">Tra cứu vé khác</Link>
    </section>
  );
}
