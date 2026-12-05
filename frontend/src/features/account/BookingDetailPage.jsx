import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Card } from '@/components/ui/card';
import { useAuth } from '../auth/AuthProvider.jsx';
import { bookingApi } from './booking.api.js';
import { BookingSummary, getRefundNote } from './BookingSummary.jsx';
import { normalizeBooking } from './normalizeBooking.js';

export function BookingDetailPage() {
  const { user, token } = useAuth();
  const { referenceCode } = useParams();
  const { state } = useLocation();
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['bookings', 'detail', user?.id, referenceCode],
    queryFn: async () => normalizeBooking(await bookingApi.detail(referenceCode, token)),
    enabled: Boolean(user?.id && token && referenceCode),
    retry: false,
  });

  function renderDetail() {
    if (isPending) return <LoadingState message="Đang tải chi tiết đặt vé..." />;
    if (isError) {
      if (error.status === 401) {
        return (
          <div className="space-y-3 text-center">
            <ErrorState title="Cần đăng nhập" message="Vui lòng đăng nhập để xem đơn đặt vé." />
            <Link to="/login" className="inline-block text-blue-700 underline">Đăng nhập</Link>
          </div>
        );
      }
      if (error.status === 403 || error.status === 404) {
        return <ErrorState title="Không tìm thấy đơn đặt vé" message="Vui lòng kiểm tra lại mã đặt vé." />;
      }
      return <ErrorState title="Không thể tải chi tiết đặt vé" onRetry={() => refetch()} />;
    }

    const refundNote = getRefundNote(data.confirmationStatus);
    return (
      <>
        <Card className="min-w-0 space-y-4 p-5 wrap-anywhere">
          <h2 className="text-xl font-semibold">{data.referenceCode ?? 'Mã đặt vé không xác định'}</h2>
          <BookingSummary booking={data} showHoldExpiry={data.status === 'pending'} />
          {refundNote && <p className="text-sm text-slate-700">Hoàn tiền: {refundNote}.</p>}
        </Card>
        <section aria-labelledby="account-eticket" className="space-y-2">
          <h2 id="account-eticket" className="text-xl font-semibold">Vé điện tử</h2>
          <p className="text-sm text-slate-600">Chưa khả dụng</p>
        </section>
      </>
    );
  }

  return (
    <section className="min-w-0 space-y-6 py-8">
      <Link to={{ pathname: '/account/bookings', search: state?.listSearch }}
        className="text-sm font-medium text-blue-700 underline">Quay lại lịch sử đặt vé</Link>
      <h1 className="text-3xl font-bold text-slate-900">Chi tiết đặt vé</h1>
      {renderDetail()}
    </section>
  );
}
