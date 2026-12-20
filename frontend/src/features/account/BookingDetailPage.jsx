import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '../auth/AuthProvider.jsx';
import { cancelCustomerBooking } from '../booking/booking.api.js';
import { bookingApi } from './booking.api.js';
import { BookingSummary, getRefundNote } from './BookingSummary.jsx';
import { LoginPrompt } from './LoginPrompt.jsx';
import { normalizeBooking } from './normalizeBooking.js';

// Intent states in which the booking is still confirmed but a cancellation is already under way.
const PENDING_CANCELLATION = new Set(['preparing', 'refund_pending', 'refunded']);

export function BookingDetailPage() {
  const { user, token } = useAuth();
  const { referenceCode } = useParams();
  const { state } = useLocation();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [cancelError, setCancelError] = useState(null);
  const inFlight = useRef(false);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['bookings', 'detail', user?.id, referenceCode],
    queryFn: async () => normalizeBooking(await bookingApi.detail(referenceCode, token)),
    enabled: Boolean(user?.id && token && referenceCode),
    retry: false,
  });

  async function cancelBooking() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setCancelError(null);
    try {
      const result = await cancelCustomerBooking(data.bookingId, token);
      if (result.status === 200 && result.data?.status === 'cancelled' && result.data?.paymentStatus === 'refunded') {
        setMessage({ type: 'completed', text: 'Đã hủy đặt vé và hoàn tiền.' });
      } else if (result.status === 202 && result.data?.cancellationStatus === 'refund_pending') {
        setMessage({ type: 'pending', text: 'Đã gửi yêu cầu hủy, đang chờ hoàn tiền.' });
      } else {
        throw new Error('Không thể xác định kết quả hủy. Vui lòng kiểm tra lại trạng thái đặt vé.');
      }
      setDialogOpen(false);
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['bookings', 'mine', user.id] }),
      ]);
    } catch (err) {
      const statusMessages = { 401: 'Vui lòng đăng nhập lại để hủy đặt vé.', 403: 'Bạn không có quyền hủy booking này.', 404: 'Không tìm thấy đơn đặt vé.' };
      setCancelError(statusMessages[err.status] || err.message || 'Không thể hoàn tất yêu cầu.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function renderDetail() {
    if (isPending) return <LoadingState message="Đang tải chi tiết đặt vé..." />;
    if (isError && !data) {
      if (error.status === 401) {
        return <LoginPrompt />;
      }
      // 400 means the code in the URL is malformed, which is the same as not finding it.
      if ([400, 403, 404].includes(error.status)) {
        return <ErrorState title="Không tìm thấy đơn đặt vé" message="Vui lòng kiểm tra lại mã đặt vé." />;
      }
      return <ErrorState title="Không thể tải chi tiết đặt vé" onRetry={() => refetch()} />;
    }

    const refundNote = getRefundNote(data.confirmationStatus);
    // The server's cancellation intent, not client state, decides this after a reload.
    const cancellationInProgress = data.status === 'confirmed' && PENDING_CANCELLATION.has(data.cancellationStatus);
    const canCancel = user?.role === 'customer' && token && data.bookingId && data.status === 'confirmed'
      && data.usedTickets === 0 && data.cancelledTickets === 0
      && data.paymentStatus !== 'refunded' && !refundNote && !message && !cancellationInProgress;
    // Same blockers as canCancel: no link while a refund or a just-sent cancel is in flight.
    const canLookupTickets = data.status === 'confirmed' && data.cancelledTickets === 0
      && data.paymentStatus !== 'refunded' && !refundNote && !message && !cancellationInProgress;
    return (
      <>
        <Card className="min-w-0 space-y-4 p-5 wrap-anywhere">
          <h2 className="text-xl font-semibold">{data.referenceCode ?? 'Mã đặt vé không xác định'}</h2>
          <BookingSummary booking={data} showHoldExpiry={data.status === 'pending'} />
          {refundNote && <p className="text-sm text-slate-700">Hoàn tiền: {refundNote}.</p>}
          {message && <p role="status" className="text-sm text-slate-700">{message.text}</p>}
          {!message && cancellationInProgress && (
            <p role="status" className="text-sm text-slate-700">Đã gửi yêu cầu hủy, đang chờ hoàn tiền.</p>
          )}
          {canCancel && <Button variant="destructive" onClick={() => { setCancelError(null); setDialogOpen(true); }}>Hủy đặt vé</Button>}
        </Card>
        <Dialog open={dialogOpen} onClose={submitting ? undefined : () => setDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>Xác nhận hủy đặt vé</DialogTitle>
            <DialogDescription>Bạn có muốn gửi yêu cầu hủy đặt vé này?</DialogDescription>
          </DialogHeader>
          {cancelError && <p role="alert" className="text-sm text-red-700">{cancelError}</p>}
          <DialogFooter>
            <Button variant="secondary" disabled={submitting} onClick={() => setDialogOpen(false)}>Quay lại</Button>
            <Button variant="destructive" disabled={submitting} onClick={cancelBooking}>
              {submitting ? 'Đang xử lý...' : 'Xác nhận hủy'}
            </Button>
          </DialogFooter>
        </Dialog>
        <section aria-labelledby="account-eticket" className="space-y-2">
          <h2 id="account-eticket" className="text-xl font-semibold">Vé điện tử</h2>
          {canLookupTickets ? (
            <p className="text-sm text-slate-600">
              Vé và mã QR chỉ hiển thị sau khi xác minh bằng mã đặt vé, email và mã xác minh gửi tới email.{' '}
              <Link to="/tickets" className="inline-flex min-h-6 items-center font-medium text-blue-700 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">Tra cứu vé bảo mật</Link>
            </p>
          ) : (
            <p className="text-sm text-slate-600">Chưa khả dụng</p>
          )}
        </section>
      </>
    );
  }

  return (
    <section className="min-w-0 space-y-6 py-8">
      <Link to={{ pathname: '/account/bookings', search: state?.listSearch }}
        className="inline-flex min-h-6 items-center text-sm font-medium text-blue-700 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">Quay lại lịch sử đặt vé</Link>
      <h1 className="text-3xl font-bold text-slate-900">Chi tiết đặt vé</h1>
      {renderDetail()}
    </section>
  );
}
