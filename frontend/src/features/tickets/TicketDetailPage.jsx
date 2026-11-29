import { Link, Navigate } from 'react-router';
import { useTicketSession } from './TicketSession.jsx';

const formatDate = (date) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(date));

export function TicketDetailPage() {
  const { verifiedData, setVerifiedData } = useTicketSession();
  if (!verifiedData) return <Navigate to="/tickets" replace />;
  const tickets = verifiedData.tickets || [];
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
