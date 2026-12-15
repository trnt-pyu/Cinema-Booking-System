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
  // The booking-history API (PR #129) names combos `items`; older drafts used `combos`.
  const comboList = Array.isArray(booking?.combos) ? booking.combos : booking?.items;
  const combos = Array.isArray(comboList)
    ? comboList
      .map((combo) => ({ name: text(combo?.name), quantity: count(combo?.quantity) }))
      .filter(({ name, quantity }) => name && quantity > 0)
    : [];

  return {
    bookingId: text(booking?.bookingId),
    usedTickets: count(booking?.tickets?.byStatus?.used),
    cancelledTickets: count(booking?.tickets?.byStatus?.cancelled),
    referenceCode: text(booking?.referenceCode),
    status: text(booking?.status),
    totalAmountVnd: count(booking?.totalAmountVnd),
    seatCount: count(booking?.seatCount),
    holdExpiresAt: dateTime(booking?.holdExpiresAt),
    posterUrl: text(booking?.showtime?.posterUrl),
    movieTitle: text(booking?.movieTitle) ?? text(booking?.movie?.title) ?? text(booking?.showtime?.movieTitle),
    cinemaName: text(booking?.cinemaName) ?? text(booking?.cinema?.name) ?? text(booking?.showtime?.cinemaName),
    roomName: text(booking?.roomName) ?? text(booking?.room?.name) ?? text(booking?.showtime?.roomName),
    startsAt: dateTime(booking?.startsAt) ?? dateTime(booking?.showtime?.startsAt),
    seats,
    combos,
    // Latest cancellation intent from the Customer detail API (absent in lists).
    cancellationStatus: text(booking?.cancellation?.status),
    paymentStatus: text(raw?.payment?.status) ?? text(booking?.payment?.status),
    confirmationStatus: text(raw?.confirmationStatus) ?? text(booking?.confirmationStatus)
      ?? text(raw?.payment?.confirmationStatus) ?? text(booking?.payment?.confirmationStatus),
  };
}
