import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { ErrorState } from '../../components/common/ErrorState.jsx';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { Button } from '../../components/ui/button.jsx';
import { Card, CardContent } from '../../components/ui/card.jsx';
import { formatVnd } from '../../lib/format.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getCustomerBookings } from './booking.api.js';

const PAGE_SIZE = 10;

export function BookingHistoryPage() {
  const { token, user } = useAuth();
  const [page, setPage] = useState(1);
  const historyQuery = useQuery({
    queryKey: ['booking-history', user?.id, page],
    queryFn: () => getCustomerBookings(token, { page, limit: PAGE_SIZE }),
    enabled: user?.role === 'customer' && Boolean(token),
  });

  if (!user) return <EmptyState title="Đăng nhập để xem lịch sử" description="Lịch sử đặt vé được bảo vệ theo tài khoản Customer." action={<Link to="/login" className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Đăng nhập</Link>} />;
  if (user.role !== 'customer') return <EmptyState title="Chỉ dành cho Customer" description="Lịch sử đặt vé cá nhân chỉ áp dụng cho tài khoản khách hàng." />;
  if (historyQuery.isLoading) return <LoadingState message="Đang tải lịch sử đặt vé..." />;
  if (historyQuery.isError) return <ErrorState message={historyQuery.error.message} onRetry={historyQuery.refetch} />;

  const bookings = historyQuery.data?.data || [];
  const pagination = historyQuery.data?.pagination || { page: 1, totalPages: 0 };
  if (bookings.length === 0 && pagination.total === 0) {
    return <EmptyState title="Bạn chưa có đơn đặt vé" description="Các đơn đã đặt bằng tài khoản này sẽ xuất hiện tại đây." action={<Link to="/movies" className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Đặt vé ngay</Link>} />;
  }

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold">Lịch sử đặt vé</h1><p className="mt-1 text-sm text-slate-500">Theo dõi trạng thái và thông tin suất chiếu của bạn.</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        {bookings.map((booking) => (
          <Card key={booking.bookingId}>
            <CardContent className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="font-bold text-slate-900">{booking.movieTitle}</h2><p className="text-xs text-slate-500">{booking.cinemaName} · {booking.roomName}</p></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${booking.status === 'confirmed' ? 'bg-emerald-100 text-emerald-800' : booking.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{booking.status}</span>
              </div>
              <p className="text-sm text-slate-600">{new Date(booking.startsAt).toLocaleString('vi-VN')}</p>
              <p className="text-sm">Ghế: <strong>{booking.seats.join(', ') || '—'}</strong></p>
              <div className="flex items-end justify-between border-t border-slate-100 pt-3">
                <div><p className="text-xs text-slate-500">Mã đơn</p><p className="font-mono text-xs">{booking.referenceCode}</p></div>
                <strong className="text-blue-700">{formatVnd(booking.totalAmountVnd)}</strong>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="flex items-center justify-between gap-4" aria-label="Phân trang lịch sử đặt vé">
        <Button type="button" variant="secondary" disabled={page <= 1 || historyQuery.isFetching} onClick={() => setPage((current) => current - 1)}>
          Trang trước
        </Button>
        <p className="text-sm text-slate-600">Trang {pagination.page} / {pagination.totalPages}</p>
        <Button type="button" variant="secondary" disabled={page >= pagination.totalPages || historyQuery.isFetching} onClick={() => setPage((current) => current + 1)}>
          Trang sau
        </Button>
      </div>
    </section>
  );
}
