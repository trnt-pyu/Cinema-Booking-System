import { request } from '../auth/auth.api.js';

function buildQuery(filters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value !== null && value !== undefined) {
      query.set(key, String(value));
    }
  }
  return query.toString();
}

function bookingList(path, filters, token) {
  const query = buildQuery(filters);
  return request(`${path}${query ? `?${query}` : ''}`, { token, raw: true });
}

export function getCustomerBookingHistory(filters, token) {
  return bookingList('/bookings/me', filters, token);
}

export function getCustomerBookingDetail(referenceCode, token) {
  return request(`/bookings/${encodeURIComponent(referenceCode)}`, { token, raw: true });
}

export function getAdminBookings(filters, token) {
  return bookingList('/admin/bookings', filters, token);
}

