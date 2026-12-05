export const bookingStatusLabels = {
  pending: 'Đang chờ thanh toán',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  expired: 'Hết hạn giữ chỗ',
};

export function isBookingStatus(status) {
  return typeof status === 'string' && Object.hasOwn(bookingStatusLabels, status);
}

const text = (value) => typeof value === 'string' && value.trim() ? value : null;
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const dateTime = (value) => text(value) && Number.isFinite(Date.parse(value)) ? value : null;

export function normalizeBooking(raw) {
  const booking = raw?.booking ?? raw;
  const seats = Array.isArray(booking?.seats)
    ? booking.seats.map((seat) => text(seat) ?? text(seat?.label)).filter(Boolean)
    : [];
  const combos = Array.isArray(booking?.combos)
    ? booking.combos
      .map((combo) => ({ name: text(combo?.name), quantity: count(combo?.quantity) }))
      .filter(({ name, quantity }) => name && quantity !== null)
    : [];

  return {
    referenceCode: text(booking?.referenceCode),
    status: text(booking?.status),
    totalAmountVnd: count(booking?.totalAmountVnd),
    seatCount: count(booking?.seatCount),
    holdExpiresAt: dateTime(booking?.holdExpiresAt),
    movieTitle: text(booking?.movieTitle) ?? text(booking?.movie?.title),
    cinemaName: text(booking?.cinemaName) ?? text(booking?.cinema?.name),
    roomName: text(booking?.roomName) ?? text(booking?.room?.name),
    startsAt: dateTime(booking?.startsAt) ?? dateTime(booking?.showtime?.startsAt),
    seats,
    combos,
    paymentStatus: text(raw?.payment?.status) ?? text(booking?.payment?.status),
    confirmationStatus: text(raw?.confirmationStatus) ?? text(booking?.confirmationStatus)
      ?? text(raw?.payment?.confirmationStatus) ?? text(booking?.payment?.confirmationStatus),
  };
}
