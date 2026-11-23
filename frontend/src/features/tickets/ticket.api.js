const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';

async function post(path, data) {
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    cache: 'no-store',
    credentials: 'same-origin',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = payload.error?.code;
    const messages = {
      RATE_LIMITED: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau.',
      VALIDATION_ERROR: 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.',
      INVALID_OR_EXPIRED_CODE: 'Mã xác minh không đúng hoặc đã hết hạn.',
      LOOKUP_UNAVAILABLE: 'Dịch vụ gửi mã xác minh chưa sẵn sàng.',
    };
    throw new Error(messages[code] || 'Không thể kết nối dịch vụ tra cứu vé.');
  }
  return payload.data;
}

export function requestTicketLookup(data) {
  return post('/tickets/lookup/request', data);
}
export function verifyTicketLookup(data) {
  return post('/tickets/lookup/verify', data);
}
