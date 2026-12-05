import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getAdminBookings } from '../booking/booking.api.js';
import { allCinemas } from '../cinema/cinema.api.js';
import { formatVietnamDateTime, formatVnd } from '../../lib/format.js';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Input } from '@/components/ui/input.jsx';
import { Select } from '@/components/ui/select.jsx';

const STATUS_OPTIONS = [
  ['', 'Tất cả trạng thái'],
  ['pending', 'Đang chờ'],
  ['confirmed', 'Đã xác nhận'],
  ['cancelled', 'Đã hủy'],
  ['expired', 'Đã hết hạn'],
];

const STATUS_LABELS = Object.fromEntries(STATUS_OPTIONS.slice(1));
const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-rose-50 text-rose-800 border-rose-200',
  expired: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function AdminBookingsPage() {
  const { token } = useAuth();
  const context = useOutletContext() || {};
  const currentRole = context.currentRole || 'admin';
  const assignedCinemaId = context.assignedCinemaId || '';
  const managerMissingScope = currentRole === 'manager' && !assignedCinemaId;
  const [status, setStatus] = useState('');
  const [cinemaId, setCinemaId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const effectiveCinemaId = currentRole === 'manager' ? assignedCinemaId : cinemaId;

  const cinemasQuery = useQuery({
    queryKey: ['booking-cinemas'],
    queryFn: allCinemas,
    enabled: currentRole === 'admin',
  });
  const query = useQuery({
    queryKey: ['admin-bookings', effectiveCinemaId, status, fromDate, toDate, search, page],
    queryFn: () => getAdminBookings({
      cinemaId: effectiveCinemaId,
      status,
      fromDate,
      toDate,
      query: search,
      page,
      limit: 20,
    }, token),
    enabled: Boolean(token) && !managerMissingScope,
  });

  if (managerMissingScope) {
    return <ErrorState title="Chưa có phạm vi rạp" message="Tài khoản quản lý chưa được phân công cụm rạp." />;
  }

  const bookings = query.data?.data || [];
  const pagination = query.data?.pagination;
  const summary = query.data?.summary || {
    totalBookings: 0,
    confirmedRevenueVnd: 0,
    byStatus: { pending: 0, confirmed: 0, cancelled: 0, expired: 0 },
  };

  const resetPage = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  return (
    <section className="space-y-6" data-testid="admin-bookings-page">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-xl font-bold text-slate-900">Quản Lý Đơn Đặt Vé</h2>
        <p className="mt-1 text-sm text-slate-600">
          {currentRole === 'manager'
            ? 'Chỉ hiển thị booking thuộc cụm rạp đang được phân công.'
            : 'Theo dõi booking trên toàn hệ thống.'}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500">Tổng đơn</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{summary.totalBookings}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-xs font-semibold text-emerald-700">Đã xác nhận</p>
          <p className="mt-1 text-2xl font-bold text-emerald-800">{summary.byStatus?.confirmed || 0}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs font-semibold text-amber-700">Đang chờ</p>
          <p className="mt-1 text-2xl font-bold text-amber-800">{summary.byStatus?.pending || 0}</p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <p className="text-xs font-semibold text-blue-700">Doanh thu đã xác nhận</p>
          <p className="mt-1 text-lg font-bold text-blue-900">{formatVnd(summary.confirmedRevenueVnd)}</p>
        </div>
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="booking-search">Mã booking</label>
          <Input
            id="booking-search"
            value={search}
            onChange={resetPage(setSearch)}
            placeholder="BK-..."
          />
        </div>
        <Select label="Trạng thái" value={status} onChange={resetPage(setStatus)}>
          {STATUS_OPTIONS.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
        </Select>
        {currentRole === 'admin' ? (
          <Select label="Cụm rạp" value={cinemaId} onChange={resetPage(setCinemaId)}>
            <option value="">Toàn hệ thống</option>
            {(cinemasQuery.data || []).map((cinema) => (
              <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
            ))}
          </Select>
        ) : (
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-700">Cụm rạp đang xem</p>
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {assignedCinemaId}
            </p>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="booking-from">Từ ngày</label>
          <Input id="booking-from" type="date" value={fromDate} onChange={resetPage(setFromDate)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="booking-to">Đến ngày</label>
          <Input id="booking-to" type="date" value={toDate} onChange={resetPage(setToDate)} />
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState message="Đang tải danh sách booking..." />
      ) : query.isError ? (
        <ErrorState message={query.error?.message} onRetry={query.refetch} />
      ) : bookings.length === 0 ? (
        <EmptyState title="Không có booking phù hợp" description="Hãy thay đổi bộ lọc hoặc khoảng thời gian." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Khách</th>
                <th className="px-4 py-3">Phim & suất</th>
                <th className="px-4 py-3">Cụm rạp</th>
                <th className="px-4 py-3">Ghế</th>
                <th className="px-4 py-3">Tổng tiền</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Ngày đặt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookings.map((booking) => (
                <tr key={booking.bookingId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">{booking.referenceCode}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{booking.customer?.displayName || 'Khách đã đăng ký'}</div>
                    <div className="text-xs text-slate-500">{booking.customer?.emailMasked || 'Email không có'}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{booking.showtime.movieTitle}</div>
                    <div className="text-xs text-slate-500">{formatVietnamDateTime(booking.showtime.startsAt)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{booking.showtime.cinemaName}</div>
                    <div className="text-xs text-slate-500">{booking.showtime.roomName}</div>
                  </td>
                  <td className="px-4 py-3">{booking.seats.map((seat) => seat.label).join(', ') || `${booking.seatCount} ghế`}</td>
                  <td className="px-4 py-3 font-semibold text-blue-700">{formatVnd(booking.totalAmountVnd)}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[booking.status]}`}>
                      {STATUS_LABELS[booking.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{formatVietnamDateTime(booking.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination?.totalPages > 1 && (
        <nav className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3" aria-label="Phân trang quản lý booking">
          <p className="text-xs text-slate-600">{pagination.total} booking · Trang {page}/{pagination.totalPages}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((value) => value + 1)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              Sau
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

