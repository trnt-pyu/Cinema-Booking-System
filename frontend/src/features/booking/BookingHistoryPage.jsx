import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { cancelCustomerBooking, getCustomerBookings } from './booking.api.js';

const dateTime = (value) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value));

const money = (value) => new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
}).format(value);

export function BookingHistoryPage() {
  const { token } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getCustomerBookings(token);
      setBookings(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) void load();
  }, [load, token]);

  const now = useMemo(() => Date.now(), [bookings]);
  async function cancel(booking) {
    if (!globalThis.confirm(`Xác nhận hủy ${booking.referenceCode} và hoàn 100% số tiền đã thanh toán?`)) {
      return;
    }
    setBusyId(booking.bookingId);
    setError('');
    setNotice('');
    try {
      const result = await cancelCustomerBooking(booking.bookingId, token);
      setNotice(result.status === 202
        ? 'Đã ghi nhận hủy vé. Hoàn tiền đang được xác nhận; booking vẫn được giữ nguyên cho đến khi máy chủ xác nhận.'
        : 'Hủy vé và hoàn tiền đã được xác nhận thành công.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <p role="status">Đang tải lịch sử đặt vé...</p>;
  return (
    <section className="max-w-5xl mx-auto space-y-6">
      <header>
        <h1 className="text-3xl font-bold text-slate-900">Đơn đặt vé của tôi</h1>
        <p className="mt-2 text-slate-600">
          Vé đã xác nhận có thể hủy trước giờ chiếu ít nhất 120 phút. Hoàn tiền 100%.
        </p>
      </header>
      {error && (
        <div role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">
          <p>{error}</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={load}>Thử lại</button>
        </div>
      )}
      {notice && <p role="status" className="rounded-lg bg-blue-50 p-4 text-blue-900">{notice}</p>}
      {!bookings.length && <p className="rounded-xl bg-white p-8 text-center">Bạn chưa có đơn đặt vé.</p>}
      <div className="space-y-4">
        {bookings.map((booking) => {
          const cancellable = booking.status === 'confirmed'
            && booking.tickets.byStatus.valid > 0
            && booking.tickets.byStatus.used === 0
            && booking.tickets.byStatus.cancelled === 0
            && new Date(booking.showtime.startsAt).getTime() - now >= 120 * 60 * 1000;
          return (
            <article key={booking.bookingId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap justify-between gap-4">
                <div>
                  <h2 className="font-bold text-lg">{booking.showtime.movieTitle}</h2>
                  <p className="text-sm text-slate-600">{booking.referenceCode} · {booking.showtime.cinemaName}</p>
                  <p className="mt-2 text-sm">Suất chiếu: {dateTime(booking.showtime.startsAt)}</p>
                  <p className="text-sm">Ghế: {booking.seats.map((seat) => seat.label).join(', ')}</p>
                  <p className="font-semibold">Tổng tiền: {money(booking.totalAmountVnd)}</p>
                </div>
                <div className="text-sm">
                  <p>Booking: <strong>{booking.status}</strong></p>
                  <p>Thanh toán: <strong>{booking.payment?.status || 'chưa xác nhận'}</strong></p>
                  <p>Vé chưa sử dụng: <strong>{booking.tickets.byStatus.valid}</strong></p>
                </div>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={!cancellable || busyId === booking.bookingId}
                  onClick={() => cancel(booking)}
                  className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {busyId === booking.bookingId ? 'Đang xử lý...' : 'Hủy vé và hoàn 100%'}
                </button>
                {!cancellable && booking.status === 'confirmed' && (
                  <p className="mt-2 text-sm text-slate-500">
                    Không thể hủy: đã qua hạn 120 phút hoặc đã sử dụng một phần vé.
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
