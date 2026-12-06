import { CheckCircle2, CircleX, Clock, RotateCcw, Ticket } from 'lucide-react';
import { Link } from 'react-router';
import { Card, CardContent } from '../../components/ui/card.jsx';
import { formatVnd } from '../../lib/format.js';

export function PaymentResultPage({ booking, payment }) {
  const confirmationComplete = payment?.confirmationStatus === 'completed';
  const succeeded = payment?.status === 'succeeded' && confirmationComplete;
  const refunded = payment?.status === 'refunded' || payment?.confirmationStatus === 'refunded';
  const failed = payment?.status === 'failed' && confirmationComplete;
  const pending = !succeeded && !refunded && !failed;
  const Icon = succeeded ? CheckCircle2 : pending ? Clock : refunded ? RotateCcw : CircleX;
  const title = succeeded
    ? 'Booking đã được xác nhận'
    : refunded
      ? 'Giao dịch đã được hoàn tiền'
      : failed
        ? 'Thanh toán thất bại'
        : 'Đang xác nhận thanh toán';

  return (
    <Card className="mx-auto max-w-2xl overflow-hidden">
      <div className={succeeded ? 'bg-emerald-600 px-6 py-10 text-center text-white' : pending ? 'bg-amber-500 px-6 py-10 text-center text-white' : 'bg-slate-700 px-6 py-10 text-center text-white'}>
        <Icon className="mx-auto h-14 w-14" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-white/90">
          {succeeded
            ? 'Core Service đã xác nhận Booking. Bạn có thể tra cứu thông tin vé bằng mã đặt chỗ.'
            : refunded
              ? 'Payment Service đã ghi nhận hoàn tiền sau khi Core không thể xác nhận Booking.'
              : failed
                ? 'Payment Service ghi nhận giao dịch thất bại và Core đã xử lý Booking tương ứng.'
                : 'Payment đã được ghi nhận nhưng Booking chưa có xác nhận cuối cùng. Vui lòng thử kiểm tra lại trạng thái giao dịch.'}
        </p>
      </div>
      <CardContent className="space-y-5 p-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Mã đặt vé</dt>
            <dd className="mt-1 break-all font-mono font-bold text-slate-900">{booking?.referenceCode || '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Số tiền Booking</dt>
            <dd className="mt-1 font-bold text-slate-900">{formatVnd(booking?.totalAmountVnd ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Trạng thái Payment</dt>
            <dd className="mt-1 font-semibold text-slate-900">{payment?.status || 'unknown'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Xác nhận Core</dt>
            <dd className="mt-1 font-semibold text-slate-900">{payment?.confirmationStatus || 'pending'}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 sm:flex-row sm:items-center">
          {succeeded ? <Ticket className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />}
          {succeeded
            ? 'Không hiển thị QR hoặc thông tin vé tại bước Payment. Hãy dùng chức năng tra cứu vé để xem dữ liệu do Ticket Service cấp.'
            : 'Không được xem giao dịch là hoàn tất nếu Core chưa xác nhận Booking.'}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link to="/movies" className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50">Chọn suất khác</Link>
          {succeeded && <Link to="/tickets" className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">Tra cứu vé</Link>}
        </div>
      </CardContent>
    </Card>
  );
}
