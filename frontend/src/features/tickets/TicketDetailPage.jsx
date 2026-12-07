import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useTicketSession } from './TicketSession.jsx';
import { cancelGuestBooking } from '../booking/booking.api.js';
import { requestTicketLookup } from './ticket.api.js';

const formatDate = (date) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(date));

export function TicketDetailPage() {
  const { verifiedData, setVerifiedData } = useTicketSession();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [lookupId, setLookupId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  if (!verifiedData) return <Navigate to="/tickets" replace />;
  const tickets = verifiedData.tickets || [];
  const canCancel = tickets.length > 0
    && tickets.every((ticket) => ticket.status === 'valid')
    && new Date(tickets[0].startsAt).getTime() - Date.now() >= 120 * 60 * 1000;

  async function requestCancellationCode() {
    setCancelOpen(true);
    setBusy(true);
    setError('');
    try {
      const result = await requestTicketLookup(verifiedData.cancellation);
      setLookupId(result.lookupId);
      setCode('');
      setStatus('Mã xác minh hủy đã được gửi. Nhập mã để hoàn tất yêu cầu.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function beginCancellation() {
    if (!globalThis.confirm('Bạn chắc chắn muốn hủy booking này và yêu cầu hoàn 100%?')) return;
    await requestCancellationCode();
  }

  async function submitCancellation(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await cancelGuestBooking(
        verifiedData.booking.bookingId,
        lookupId,
        code,
      );
      setStatus(result.status === 202
        ? 'Đang chờ hoàn tiền được xác nhận. Chưa được xem là hủy thành công.'
        : 'Đã hủy vé và xác nhận hoàn tiền thành công.');
      if (result.status === 200) {
        setVerifiedData({
          ...verifiedData,
          tickets: tickets.map((ticket) => ({ ...ticket, status: 'cancelled', qrDataUrl: null, manualCode: null })),
        });
        setCancelOpen(false);
      } else {
        setStatus('Đang chờ hoàn tiền được xác nhận. Bạn có thể nhập lại cùng mã để kiểm tra kết quả.');
      }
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
      {status && <p role="status" className="rounded-lg bg-blue-50 p-4 text-blue-900">{status}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{error}</p>}
      {(canCancel || cancelOpen) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-amber-900">
            Có thể hủy trước giờ chiếu ít nhất 120 phút. Hệ thống chỉ xác nhận thành công sau khi hoàn tiền thành công.
          </p>
          {!cancelOpen && <button type="button" onClick={beginCancellation} disabled={busy}
            className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
            Hủy booking và hoàn 100%
          </button>}
          {cancelOpen && lookupId && (
            <form onSubmit={submitCancellation} className="space-y-3">
              <label htmlFor="cancel-code" className="block text-sm font-semibold">Mã xác minh hủy gồm 6 chữ số</label>
              <input id="cancel-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required
                value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2" />
              <button type="submit" disabled={busy || code.length !== 6}
                className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
                {busy ? 'Đang xác nhận...' : 'Xác nhận hủy và hoàn tiền'}
              </button>
            </form>
          )}
          {cancelOpen && (
            <button type="button" onClick={requestCancellationCode} disabled={busy}
              className="rounded-lg border border-slate-400 px-4 py-2 font-semibold disabled:opacity-50">
              {busy ? 'Đang gửi mã...' : 'Gửi lại mã xác minh'}
            </button>
          )}
        </div>
      )}
      {!canCancel && !cancelOpen && tickets.some((ticket) => ticket.status === 'valid') && (
        <p className="text-sm text-slate-600">
          Booking này không thể hủy vì đã trong khung 120 phút trước giờ chiếu hoặc có vé đã sử dụng.
        </p>
      )}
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
