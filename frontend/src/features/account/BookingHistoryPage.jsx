import { useState } from 'react';
import { MoviePoster } from '../movies/MoviePoster.jsx';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '../auth/AuthProvider.jsx';
import { bookingApi, readBookingList } from './booking.api.js';
import { BookingSummary } from './BookingSummary.jsx';
import { LoginPrompt } from './LoginPrompt.jsx';
import { bookingStatusLabels, isBookingStatus, normalizeBooking } from './normalizeBooking.js';

const limit = 10;

function CopyReference({ code }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await globalThis.navigator.clipboard.writeText(code);
      setMessage('Đã sao chép');
    } catch {
      setMessage('Hãy chọn mã để sao chép thủ công.');
    }
  }
  return (
    <div className="text-sm text-slate-600">
      Mã đặt vé <code className="select-all">{code}</code>
      <Button type="button" size="sm" variant="outline" onClick={copy} className="ml-2">Sao chép</Button>
      <span role="status" className="block">{message}</span>
    </div>
  );
}

export function BookingHistoryPage() {
  const { user, token } = useAuth();
  const [params, setParams] = useSearchParams();
  const pageParam = params.get('page') ?? '';
  const parsedPage = Number(pageParam);
  const page = /^\d+$/.test(pageParam) && Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const statusParam = params.get('status');
  const status = isBookingStatus(statusParam) ? statusParam : '';

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['bookings', 'mine', user?.id, { page, limit, status }],
    queryFn: async () => readBookingList(await bookingApi.listMine({ page, limit, status }, token)),
    enabled: Boolean(user?.id && token),
    retry: false,
  });

  function listParams(nextStatus, nextPage = 1) {
    const search = new URLSearchParams();
    if (nextPage > 1) search.set('page', String(nextPage));
    if (nextStatus) search.set('status', nextStatus);
    return search;
  }

  const pagination = data?.pagination;
  const listSearch = listParams(status, page).toString();

  function renderResults() {
    if (isPending) return <LoadingState message="Đang tải lịch sử đặt vé..." />;
    if (isError && error.status === 401) return <LoginPrompt />;
    if (isError) return <ErrorState title="Không thể tải lịch sử đặt vé" onRetry={() => refetch()} />;
    if (data.bookings.length === 0) {
      if (page > 1) {
        return <EmptyState title="Trang này không có đơn đặt vé" description="Quay về trang đầu để xem danh sách."
          action={<Button onClick={() => setParams(listParams(status))}>Về trang đầu</Button>} />;
      }
      return status
        ? <EmptyState title="Không tìm thấy đơn đặt vé phù hợp" description="Thử một trạng thái khác."
            action={<Button onClick={() => setParams(listParams(''))}>Xóa bộ lọc</Button>} />
        : <EmptyState title="Bạn chưa có đơn đặt vé nào" description="Các đơn đặt vé của bạn sẽ xuất hiện tại đây." />;
    }

    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {data.bookings.map(normalizeBooking).map((booking, index) => (
          <Card key={booking.referenceCode ?? index} className="min-w-0 space-y-4 p-5 wrap-anywhere">
            {booking.posterUrl && (
              <div className="h-36 overflow-hidden rounded-xl bg-slate-900">
                <MoviePoster src={booking.posterUrl} title={booking.movieTitle} imgClassName="size-full object-cover object-[center_25%]" />
              </div>
            )}
            <h2 className="text-xl font-bold">{booking.movieTitle ?? booking.referenceCode ?? 'Mã đặt vé không xác định'}</h2>
            {booking.movieTitle && booking.referenceCode && <CopyReference code={booking.referenceCode} />}
            {booking.usedTickets > 0 && <p className="text-sm font-semibold text-slate-700">Đã soát {booking.usedTickets} vé</p>}
            <BookingSummary booking={booking} showMovie={false} showHoldExpiry={booking.status === 'pending'} />
            {booking.referenceCode && (
              <Link to={'/account/bookings/' + encodeURIComponent(booking.referenceCode)}
                state={{ listSearch }} className={buttonVariants({ variant: 'outline' })}>
                Xem chi tiết
              </Link>
            )}
          </Card>
        ))}
      </div>
    );
  }

  return (
    <section className="min-w-0 space-y-6 py-8">
      <h1 className="text-3xl font-bold text-slate-900">Vé của tôi</h1>
      <label className="block w-fit space-y-1 text-sm font-medium">
        <span className="block">Trạng thái</span>
        <select className="max-w-full rounded-md border border-slate-300 bg-white px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          value={status} onChange={(event) => setParams(listParams(event.target.value))}>
          <option value="">Tất cả</option>
          {Object.entries(bookingStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {renderResults()}
      {!isError && pagination?.totalPages > 1 && (
        <nav aria-label="Phân trang lịch sử đặt vé" className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="secondary" disabled={pagination.page <= 1}
            onClick={() => setParams(listParams(status, pagination.page - 1))}>Trước</Button>
          <span className="text-sm text-slate-600">Trang {pagination.page} / {pagination.totalPages}</span>
          <Button variant="secondary" disabled={pagination.page >= pagination.totalPages}
            onClick={() => setParams(listParams(status, pagination.page + 1))}>Sau</Button>
        </nav>
      )}
    </section>
  );
}
