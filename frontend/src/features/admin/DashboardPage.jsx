import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useOutletContext } from 'react-router';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getAdminBookings, getOccupancyReport, getRevenueReport } from './admin.api.js';
import { bookingStatusLabels } from '../account/normalizeBooking.js';
import { formatVietnamDateTime, formatVnd } from '../../lib/format.js';
import { Button } from '@/components/ui/button.jsx';

function localDay(offset) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
    .format(Date.now() + offset * 86400000);
}

export function DashboardPage() {
  const { currentRole, assignedCinemaId } = useOutletContext();
  if (currentRole === 'staff') return <Navigate replace to="/admin/checkin" />;
  if (currentRole === 'manager' && !assignedCinemaId) return <p>Chưa được phân công rạp.</p>;
  return <Overview cinemaId={currentRole === 'manager' ? assignedCinemaId : undefined} />;
}

function Overview({ cinemaId }) {
  const { user, token } = useAuth();
  const today = localDay(0);
  const query = useQuery({
    queryKey: ['dashboard', user.id, user.role, cinemaId, today],
    refetchInterval: 30000,
    refetchOnMount: 'always',
    queryFn: async () => {
      const range = { cinemaId, fromDate: localDay(-6), toDate: today };
      const [sales, schedule, orders] = await Promise.all([
        getRevenueReport(range, user.role),
        getOccupancyReport({ cinemaId, fromDate: today, toDate: localDay(6) }),
        getAdminBookings({ ...range, limit: 5, sortBy: 'createdAt', sortOrder: 'desc' }, token),
      ]);
      if (!sales.summary || !['totalRevenueVnd', 'ticketsSold', 'confirmedBookings'].every(key =>
        Number.isSafeInteger(sales.summary[key]) && sales.summary[key] >= 0)
        || !Array.isArray(schedule.byShowtime) || !Array.isArray(orders.data)) {
        throw new Error('Dữ liệu tổng quan không đầy đủ.');
      }
      return { sales, schedule, orders };
    },
  });
  if (query.isPending) return <p role="status">Đang tải số liệu…</p>;
  if (query.isError) return <div role="alert">Không thể tải tổng quan. <Button onClick={() => query.refetch()}>Thử lại</Button></div>;
  const { sales, schedule, orders } = query.data;
  const upcoming = schedule.byShowtime
    .filter(row => row.status === 'on_sale' && Date.parse(row.startsAt) > Date.now()
      && (!row.movieArchived || row.bookedSeats > 0))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.showtimeId.localeCompare(b.showtimeId));
  const panel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5';
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Hoạt động 7 ngày qua</h2>
          <p className="text-sm text-slate-600">Tính theo ngày tạo đơn tại Việt Nam, đến hết hôm nay.</p>
        </div>
        <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>Làm mới</Button>
      </div>
      <dl className="grid gap-3 xl:grid-cols-3">
        {[
          ['Doanh thu đã xác nhận', formatVnd(sales.summary.totalRevenueVnd)],
          ['Số vé đã bán', sales.summary.ticketsSold],
          ['Đơn đã xác nhận', sales.summary.confirmedBookings],
        ].map(([label, value]) => (
          <div key={label} className={panel}>
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="mt-2 text-2xl font-bold tabular-nums text-blue-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 xl:grid-cols-2">
        <section className={panel}>
          <h3 className="font-bold">Đơn mới nhất</h3>
          {!orders.data.length && <p className="py-4">Chưa có đơn trong kỳ.</p>}
          <ul className="divide-y divide-slate-200">
            {orders.data.map(row => (
              <li key={row.bookingId} className="py-3">
                <p className="font-medium">{row.showtime.movieTitle}</p>
                <p className="text-sm text-slate-600">{formatVietnamDateTime(row.createdAt)} · {row.payment?.status === 'failed' ? 'Thanh toán thất bại' : bookingStatusLabels[row.status]} · {formatVnd(row.totalAmountVnd)}</p>
              </li>
            ))}
          </ul>
          <Link className="font-semibold text-blue-800 underline" to="/admin/bookings">Quản lý đơn vé</Link>
        </section>
        <section className={panel}>
          <h3 className="font-bold">Lịch chiếu 7 ngày tới</h3>
          {!upcoming.length && <p className="py-4">Chưa có suất chiếu sắp tới.</p>}
          <ul className="divide-y divide-slate-200">
            {upcoming.slice(0, 5).map(row => (
              <li key={row.showtimeId} className="py-3">
                <p className="font-medium">{row.movieTitle}{row.movieArchived && <span className="ml-2 text-xs text-slate-600">Đã lưu trữ · Có vé đã bán</span>}</p>
                <p className="text-sm text-slate-600">{formatVietnamDateTime(row.startsAt)} · {row.cinemaName} · {row.roomName}</p>
                <div className="flex items-center gap-3 text-xs">
                  <progress aria-label="Tỷ lệ lấp đầy" className="h-2 min-w-0 flex-1 accent-blue-700" max="100" value={row.occupancyRatePercent} />
                  {row.bookedSeats}/{row.totalSeats} ghế
                </div>
              </li>
            ))}
          </ul>
          <Link className="font-semibold text-blue-800 underline" to="/admin/reports">Báo cáo chi tiết</Link>
        </section>
      </div>
    </section>
  );
}
