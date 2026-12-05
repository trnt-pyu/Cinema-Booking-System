import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getCustomerBookingHistory } from './booking.api.js';
import { formatVietnamDateTime, formatVnd } from '../../lib/format.js';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Select } from '@/components/ui/select.jsx';

const STATUS_OPTIONS = [
  ['', 'Tất cả trạng thái'],
  ['pending', 'Đang chờ thanh toán'],
  ['confirmed', 'Đã xác nhận'],
  ['cancelled', 'Đã hủy'],
  ['expired', 'Đã hết hạn'],
];

const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-rose-50 text-rose-800 border-rose-200',
  expired: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_LABELS = Object.fromEntries(STATUS_OPTIONS.slice(1));

export function BookingHistoryPage() {
  const { token } = useAuth();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['customer-bookings', status, page],
    queryFn: () => getCustomerBookingHistory({ status, page, limit: 8 }, token),
    enabled: Boolean(token),
  });

  const bookings = query.data?.data || [];
  const pagination = query.data?.pagination;

  return (
    <section className="space-y-6" data-testid="booking-history-page">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Tài khoản của tôi</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Lịch sử đặt vé</h1>
            <p className="mt-1 text-sm text-slate-600">Theo dõi trạng thái và thông tin suất chiếu của các đơn thuộc tài khoản này.</p>
          </div>
          <div className="w-full sm:w-56">
            <Select
              label="Lọc trạng thái"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              {STATUS_OPTIONS.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
            </Select>
          </div>
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState message="Đang tải lịch sử đặt vé..." />
      ) : query.isError ? (
        <ErrorState message={query.error?.message} onRetry={query.refetch} />
      ) : bookings.length === 0 ? (
        <EmptyState
          title="Chưa có đơn đặt vé"
          description={status ? 'Không có đơn nào phù hợp với trạng thái đã chọn.' : 'Các đơn đặt vé của bạn sẽ xuất hiện tại đây.'}
        />
      ) : (
        <div className="grid gap-4">
          {bookings.map((booking) => (
            <article key={booking.bookingId} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">{booking.showtime.movieTitle}</h2>
                    <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[booking.status] || STATUS_STYLES.pending}`}>
                      {STATUS_LABELS[booking.status] || booking.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {booking.showtime.cinemaName} · {booking.showtime.roomName}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Mã đơn</p>
                  <p className="font-mono text-sm font-bold text-slate-900">{booking.referenceCode}</p>
                </div>
              </div>

              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-slate-500">Suất chiếu</dt>
                  <dd className="font-medium text-slate-900">{formatVietnamDateTime(booking.showtime.startsAt)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Ghế</dt>
                  <dd className="font-medium text-slate-900">{booking.seats.map((seat) => seat.label).join(', ') || `${booking.seatCount} ghế`}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Tổng tiền</dt>
                  <dd className="font-bold text-blue-700">{formatVnd(booking.totalAmountVnd)}</dd>
                </div>
              </dl>
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Đặt lúc {formatVietnamDateTime(booking.createdAt)}
              </p>
            </article>
          ))}
        </div>
      )}

      {pagination?.totalPages > 1 && (
        <nav className="flex items-center justify-center gap-3" aria-label="Phân trang lịch sử đặt vé">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            Trang trước
          </button>
          <span className="text-sm text-slate-600">Trang {page} / {pagination.totalPages}</span>
          <button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((value) => value + 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            Trang sau
          </button>
        </nav>
      )}
    </section>
  );
}

