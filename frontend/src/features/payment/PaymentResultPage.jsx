import { CheckCircle2, CircleX, Clock, Ticket } from 'lucide-react';
import { Link } from 'react-router';
import { Card, CardContent } from '../../components/ui/card.jsx';
import { formatVnd } from '../../lib/format.js';

export function PaymentResultPage({ booking, payment }) {
  const succeeded = booking?.status === 'confirmed'
    && payment?.paymentStatus === 'succeeded'
    && Number(payment?.ticketsIssued) > 0;
  const Icon = succeeded ? CheckCircle2 : CircleX;

  return (
    <Card className="mx-auto max-w-2xl overflow-hidden">
      <div className={succeeded ? 'bg-emerald-600 px-6 py-10 text-center text-white' : 'bg-red-600 px-6 py-10 text-center text-white'}>
        <Icon className="mx-auto h-14 w-14" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold">
          {succeeded ? 'Thanh toán thành công' : 'Thanh toán chưa thành công'}
        </h1>
        <p className="mt-2 text-sm text-white/85">
          {succeeded
            ? 'Đơn đặt vé đã được hệ thống xác nhận và vé điện tử đã được phát hành.'
            : 'Ghế đã được mở lại. Bạn có thể quay lại chọn ghế hoặc thử lại giao dịch.'}
        </p>
      </div>
      <CardContent className="space-y-5 p-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Mã đặt vé</dt>
            <dd className="mt-1 font-mono font-bold text-slate-900">{booking.referenceCode}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Số tiền</dt>
            <dd className="mt-1 font-bold text-slate-900">{formatVnd(booking.totalAmountVnd)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Số vé phát hành</dt>
            <dd className="mt-1 flex items-center gap-2 font-semibold text-slate-900">
              <Ticket className="h-4 w-4" aria-hidden="true" />
              {payment.ticketsIssued || 0}
            </dd>
          </div>
        </dl>
        <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 sm:flex-row sm:items-center">
          <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
          {succeeded
            ? 'Giữ mã đặt vé và kiểm tra email để nhận hướng dẫn sử dụng vé.'
            : 'Không có giao dịch thành công nào được ghi nhận cho lần thanh toán này.'}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link to="/movies" className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50">Chọn suất khác</Link>
          {succeeded && <Link to="/tickets" className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">Tra cứu vé</Link>}
        </div>
      </CardContent>
    </Card>
  );
}
