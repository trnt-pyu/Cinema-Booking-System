import { getAdminAccessToken, parseErrorResponse } from '../admin/admin.api.js';
const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export function credentialPayload(value) {
  const code = value.trim();
  if (/^ctk_v1_[A-Za-z0-9_-]{43}$/.test(code)) return { qrCode: code };
  if (/^ctm_v1_[0-9a-f]{32}$/.test(code)) return { ticketCode: code };
  throw new Error('Mã vé hoặc QR không đúng định dạng.');
}
async function request(path, options = {}) {
  const token = getAdminAccessToken();
  if (!token) {
    const error = new Error('Phiên đăng nhập không hợp lệ.');
    error.status = 401; error.code = 'UNAUTHORIZED';
    error.isCurrentSession = () => !getAdminAccessToken();
    throw error;
  }
  const response = await fetch(`${base}${path}`, { ...options, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!response.ok) {
    const error = await parseErrorResponse(response);
    if (error.status === 401) error.isCurrentSession = () => getAdminAccessToken() === token;
    // Never retry a check-in POST automatically.
    throw error;
  }
  return response.json();
}
export async function submitCheckin(value) {
  return (await request('/tickets/check-in', {method:'POST', body:JSON.stringify(credentialPayload(value))})).data;
}
export function getCheckinShowtimes(page = 1, signal) { return request(`/check-in/showtimes?page=${page}&limit=20`, {signal}); }
export function getAttendees(id, page = 1, signal) { return request(`/showtimes/${encodeURIComponent(id)}/attendees?page=${page}&limit=20`, {signal}); }
