import { Badge } from '@/components/ui/badge';
import { formatVietnamDateTime, formatVnd } from '@/lib/format';
import { bookingStatusLabels, isBookingStatus } from './normalizeBooking.js';

const unknown = 'Không xác định';
const confirmationLabels = {
  not_required: 'Không cần xác nhận',
  pending: 'Đang xác nhận',
  processing: 'Đang xác nhận',
  completed: 'Đã xử lý xác nhận',
  refund_pending: 'Đang chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
};
const paymentLabels = {
  pending: 'Đang chờ thanh toán',
  succeeded: 'Đã ghi nhận thanh toán',
  failed: 'Thanh toán thất bại',
  refunded: 'Đã hoàn tiền',
};

export function getRefundNote(confirmationStatus) {
  if (confirmationStatus === 'refund_pending') return confirmationLabels.refund_pending;
  if (confirmationStatus === 'refunded') return confirmationLabels.refunded;
  return null;
}

function Field({ label, children }) {
  if (children == null) return null;
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function BookingSummary({ booking, showHoldExpiry, showMovie = true }) {
  const { status, confirmationStatus, paymentStatus } = booking;
  const confirmed = status === 'confirmed' && !getRefundNote(confirmationStatus);

  return (
    <dl className="grid gap-3 text-sm wrap-anywhere sm:grid-cols-2">
      <Field label="Trạng thái đặt vé">
        <Badge variant="secondary" className={confirmed ? 'bg-green-100 text-green-800' : undefined}>
          {isBookingStatus(status) ? bookingStatusLabels[status] : unknown}
        </Badge>
      </Field>
      <Field label="Tổng tiền">{booking.totalAmountVnd === null ? unknown : formatVnd(booking.totalAmountVnd)}</Field>
      {showMovie && <Field label="Phim">{booking.movieTitle}</Field>}
      <Field label="Rạp">{booking.cinemaName}</Field>
      <Field label="Phòng">{booking.roomName}</Field>
      <Field label="Suất chiếu">{booking.startsAt && formatVietnamDateTime(booking.startsAt)}</Field>
      <Field label="Số ghế">{booking.seatCount}</Field>
      <Field label="Ghế">{booking.seats.length ? booking.seats.join(', ') : null}</Field>
      <Field label="Combo">
        {booking.combos.length ? booking.combos.map(({ name, quantity }) => `${name} × ${quantity}`).join(', ') : null}
      </Field>
      <Field label="Giữ chỗ đến">
        {showHoldExpiry && booking.holdExpiresAt ? formatVietnamDateTime(booking.holdExpiresAt) : null}
      </Field>
      {paymentStatus && (
        <Field label="Thanh toán">
          <Badge variant="secondary">{Object.hasOwn(paymentLabels, paymentStatus) ? paymentLabels[paymentStatus] : unknown}</Badge>
        </Field>
      )}
      {confirmationStatus && (
        <Field label="Xác nhận thanh toán">
          <Badge variant="secondary">
            {Object.hasOwn(confirmationLabels, confirmationStatus) ? confirmationLabels[confirmationStatus] : unknown}
          </Badge>
        </Field>
      )}
    </dl>
  );
}
