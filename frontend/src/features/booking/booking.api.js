const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';

const messages = {
  ALREADY_CANCELLED: 'Booking đã được hủy.',
  BOOKING_NOT_CANCELLABLE: 'Booking hiện không thể hủy.',
  CANCELLATION_TOO_CLOSE: 'Chỉ có thể hủy trước giờ chiếu ít nhất 120 phút.',
  TICKET_ALREADY_CHECKED_IN: 'Vé đã được sử dụng, không thể hủy.',
  CANCELLATION_IN_PROGRESS: 'Yêu cầu hủy đang được xử lý. Vui lòng thử lại sau.',
  REFUND_FAILED: 'Hoàn tiền bị từ chối. Booking vẫn còn hiệu lực.',
  INVALID_BOOKING_ACCESS: 'Bạn không có quyền hủy booking này.',
  INVALID_OR_EXPIRED_CODE: 'Mã xác minh không đúng hoặc đã hết hạn.',
  RATE_LIMITED: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau.',
};

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    cache: 'no-store',
    credentials: 'same-origin',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(messages[payload.error?.code] || 'Không thể hoàn tất yêu cầu hủy vé.');
    error.code = payload.error?.code;
    error.status = response.status;
    throw error;
  }
  return { status: response.status, data: payload.data };
}

export async function getCustomerBookings(token) {
  const result = await request('/bookings/me?limit=100', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return result.data;
}

export async function cancelCustomerBooking(bookingId, token) {
  return request(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function cancelGuestBooking(bookingId, lookupId, code) {
  return request(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ lookupId, code }),
  });
}
