const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';

const cancellationMessages = {
  ALREADY_CANCELLED: 'Booking đã được hủy.',
  BOOKING_NOT_CANCELLABLE: 'Booking hiện không thể hủy.',
  CANCELLATION_TOO_CLOSE: 'Chỉ có thể hủy trước giờ chiếu ít nhất 120 phút.',
  TICKET_ALREADY_CHECKED_IN: 'Vé đã được sử dụng, không thể hủy.',
  CANCELLATION_IN_PROGRESS: 'Yêu cầu hủy đang được xử lý. Vui lòng thử lại sau.',
  CANCELLATION_UNAVAILABLE: 'Dịch vụ hủy vé tạm thời chưa sẵn sàng.',
  REFUND_FAILED: 'Hoàn tiền bị từ chối. Booking vẫn còn hiệu lực.',
  INVALID_BOOKING_ACCESS: 'Bạn không có quyền hủy booking này.',
  INVALID_OR_EXPIRED_CODE: 'Mã xác minh không đúng hoặc đã hết hạn.',
  RATE_LIMITED: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau.',
};

async function bookingRequest(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      cancellationMessages[payload.error?.code]
      || payload.error?.message
      || 'Không thể hoàn tất yêu cầu.',
    );
    error.code = payload.error?.code;
    error.status = response.status;
    throw error;
  }
  return { status: response.status, ...payload };
}

export async function getCustomerBookings(token) {
  return bookingRequest('/bookings/me?page=1&limit=100', { token });
}

export async function cancelCustomerBooking(bookingId, token) {
  return bookingRequest(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    token,
    body: {},
  });
}

export async function cancelGuestBooking(bookingId, lookupId, code) {
  return bookingRequest(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    body: { lookupId, code },
  });
}
