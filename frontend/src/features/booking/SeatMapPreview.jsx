import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatVnd } from '../../lib/format.js';
import { getAdminAccessToken } from '../admin/admin.api.js';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export function SeatMapPreview() {
  const [params] = useSearchParams();
  const showtimeId = params.get('showtimeId');
  const [seats, setSeats] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [guest, setGuest] = useState({ fullName: '', email: '', phone: '' });
  const [result, setResult] = useState(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!showtimeId) {
      setLoading(false);
      setError('Thiếu mã suất chiếu.');
      return undefined;
    }
    const controller = new globalThis.AbortController();
    setLoading(true);
    fetch(`${baseURL}/showtimes/${encodeURIComponent(showtimeId)}/seats`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || 'Không thể tải sơ đồ ghế.');
        setSeats(body.data);
        setError('');
      })
      .catch((caught) => {
        if (caught.name !== 'AbortError') setError(caught.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [showtimeId]);

  const toggleSeat = (seat) => {
    if (seat.status !== 'available') return;
    setSelected((current) => current.includes(seat.seatId)
      ? current.filter((id) => id !== seat.seatId)
      : [...current, seat.seatId]);
  };

  const total = useMemo(
    () => seats.filter((seat) => selected.includes(seat.seatId)).reduce(
      (sum, seat) => sum + Number(seat.amountVnd || 0),
      0,
    ),
    [seats, selected],
  );

  async function createBooking() {
    setProcessing(true);
    setError('');
    setResult(null);
    try {
      const token = getAdminAccessToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${baseURL}/bookings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          showtimeId,
          seatIds: selected,
          combos: [],
          ...(!token ? { guestInfo: guest } : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || 'Không thể giữ ghế.');
      setResult(body.data);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setProcessing(false);
    }
  }

  async function processPayment(paymentResult) {
    if (!result?.bookingId) return;
    setProcessing(true);
    setError('');
    try {
      const token = getAdminAccessToken();
      const headers = {
        'Content-Type': 'application/json',
        'Idempotency-Key': `demo-${result.bookingId}`,
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (!token && result.guestCheckoutToken) {
        headers['X-Guest-Checkout-Token'] = result.guestCheckoutToken;
      }
      const response = await fetch(`${baseURL}/payments/process`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ bookingId: result.bookingId, result: paymentResult }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || 'Không thể xử lý thanh toán.');
      setResult((current) => ({ ...current, payment: body.data }));
    } catch (caught) {
      setError(caught.message);
    } finally {
      setProcessing(false);
    }
  }

  if (loading) return <p role="status">Đang tải sơ đồ ghế...</p>;

  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Chọn ghế</h1>
        <p className="mt-2 text-slate-600">Ghế được khóa trong 10 phút sau khi tạo booking.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
      <div className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-6 rounded border-t-4 border-blue-400 bg-slate-100 py-2 text-center text-xs text-slate-500">MÀN HÌNH</div>
        <div className="flex flex-wrap gap-2">
          {seats.map((seat) => (
            <button
              key={seat.seatId}
              type="button"
              aria-label={`Ghế ${seat.seatLabel}`}
              aria-pressed={selected.includes(seat.seatId)}
              disabled={seat.status !== 'available'}
              onClick={() => toggleSeat(seat)}
              className={`h-11 min-w-11 rounded border px-2 text-sm font-semibold ${
                seat.status !== 'available'
                  ? 'cursor-not-allowed bg-slate-200 text-slate-400'
                  : selected.includes(seat.seatId)
                    ? 'border-blue-700 bg-blue-600 text-white'
                    : seat.seatType === 'vip'
                      ? 'border-amber-400 bg-amber-50'
                      : seat.seatType === 'couple'
                        ? 'border-pink-400 bg-pink-50'
                        : 'border-slate-300 bg-white'
              }`}
            >
              {seat.seatLabel}
            </button>
          ))}
        </div>
        <p className="mt-5 text-sm">Đang chọn: {selected.length ? selected.map((id) => seats.find((seat) => seat.seatId === id)?.seatLabel).join(', ') : 'Chưa có'}</p>
        <p className="mt-1 font-semibold">Tạm tính: {formatVnd(total)}</p>
      </div>
      {!getAdminAccessToken() && (
        <div className="grid max-w-2xl gap-3 sm:grid-cols-3">
          <input className="rounded-lg border p-2" aria-label="Họ tên Guest" value={guest.fullName} onChange={(event) => setGuest({ ...guest, fullName: event.target.value })} placeholder="Họ tên" />
          <input className="rounded-lg border p-2" aria-label="Email Guest" type="email" value={guest.email} onChange={(event) => setGuest({ ...guest, email: event.target.value })} placeholder="Email" />
          <input className="rounded-lg border p-2" aria-label="Số điện thoại Guest" value={guest.phone} onChange={(event) => setGuest({ ...guest, phone: event.target.value })} placeholder="Số điện thoại" />
        </div>
      )}
      {!result ? (
        <button type="button" disabled={processing || selected.length === 0} onClick={createBooking} className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white disabled:opacity-50">
          {processing ? 'Đang giữ ghế...' : 'Tiếp tục đặt vé'}
        </button>
      ) : (
        <div className="max-w-2xl space-y-3 rounded-xl border border-green-200 bg-green-50 p-4">
          <p role="status" className="font-semibold">Booking {result.referenceCode} · {formatVnd(result.totalAmountVnd)}</p>
          <p className="text-sm">Giữ ghế đến {new Date(result.holdExpiresAt).toLocaleTimeString('vi-VN')}</p>
          <div className="flex gap-3">
            <button type="button" disabled={processing} onClick={() => processPayment('success')} className="rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50">Thanh toán thành công</button>
            <button type="button" disabled={processing} onClick={() => processPayment('failed')} className="rounded-lg bg-red-600 px-4 py-2 text-white disabled:opacity-50">Thanh toán thất bại</button>
          </div>
          {result.payment && <p role="status">Kết quả: {result.payment.status} · Vé phát hành: {result.payment.ticketsIssued}</p>}
        </div>
      )}
    </section>
  );
}
