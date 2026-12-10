import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { cancelCustomerBooking, getCustomerBookings } from './booking.api.js';

const formatDate = (value) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value));
const formatMoney = (value) => `${new Intl.NumberFormat('vi-VN').format(value)} VND`;
const canCancel = (booking) => (
  booking.status === 'confirmed'
  && booking.tickets.byStatus.valid > 0
  && booking.tickets.byStatus.used === 0
  && new Date(booking.showtime.startsAt).getTime() - Date.now() >= 120 * 60 * 1000
);

export function BookingHistoryPage() {
  const { token } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await getCustomerBookings(token);
      setBookings(response.data || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function cancel(booking) {
    if (!globalThis.confirm(`Hủy booking ${booking.referenceCode} và hoàn ${formatMoney(booking.totalAmountVnd)}?`)) return;
    setBusyId(booking.bookingId);
    setError('');
    try {
      const response = await cancelCustomerBooking(booking.bookingId, token);
      if (response.status === 202) {
        setMessages((current) => ({
          ...current,
          [booking.bookingId]: 'Hoàn tiền đang chờ xác nhận. Booking vẫn hiệu lực cho đến khi máy chủ xác nhận.',
        }));
      } else {
        setMessages((current) => ({
          ...current,
          [booking.bookingId]: 'Đã hủy booking và xác nhận hoàn tiền thành công.',
        }));
        await load();
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-slate-900">Booking của tôi</h1>
        <p className="mt-2 text-slate-600">Chỉ có thể hủy booking trước giờ chiếu ít nhất 120 phút và khi chưa có vé nào được check-in.</p>
      </header>
      {error && <div className="rounded-lg bg-red-50 p-4 text-red-800" role="alert">{error} <button className="underline" type="button" onClick={load}>Thử lại</button></div>}
      {loading ? <p role="status">Đang tải booking...</p> : bookings.length === 0 ? (
        <p className="rounded-xl bg-white p-8 text-center">Bạn chưa có booking.</p>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => (
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" key={booking.bookingId}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold">{booking.showtime.movieTitle}</h2>
                  <p className="text-sm text-slate-600">{booking.showtime.cinemaName} • {booking.showtime.roomName}</p>
                  <p className="mt-2 text-sm">Suất chiếu: {formatDate(booking.showtime.startsAt)}</p>
                  <p className="text-sm">Mã booking: <strong>{booking.referenceCode}</strong></p>
                  <p className="text-sm">Ghế: {booking.seats.map((seat) => seat.label).join(', ')}</p>
                  <p className="font-semibold">{formatMoney(booking.totalAmountVnd)}</p>
                </div>
                <div className="space-y-2 text-right">
                  <p className="text-sm">Trạng thái: <strong>{booking.status}</strong></p>
                  {messages[booking.bookingId] && <p role="status" className="max-w-sm text-sm text-blue-700">{messages[booking.bookingId]}</p>}
                  {canCancel(booking) && (
                    <button
                      type="button"
                      className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      disabled={busyId === booking.bookingId}
                      onClick={() => cancel(booking)}
                    >
                      {busyId === booking.bookingId ? 'Đang xử lý...' : messages[booking.bookingId] ? 'Kiểm tra lại' : 'Hủy vé và hoàn tiền'}
                    </button>
                  )}
                  {!canCancel(booking) && booking.status === 'confirmed' && (
                    <p className="max-w-sm text-sm text-amber-700">Booking không còn đủ điều kiện hủy theo chính sách 120 phút.</p>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
