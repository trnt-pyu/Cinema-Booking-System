import { request } from '../auth/auth.api.js';
import { isBookingStatus } from './normalizeBooking.js';

export const bookingApi = {
  listMine({ page = 1, limit = 10, status } = {}, token) {
    // TODO(C-08): matches the PR #129 draft (page, limit up to 100, status); re-check once #129 merges.
    const params = new URLSearchParams({ page, limit });
    if (isBookingStatus(status)) params.set('status', status);
    return request('/bookings/me?' + params, { token, raw: true });
  },
  detail(referenceCode, token) {
    return request('/bookings/' + encodeURIComponent(referenceCode), { token });
  },
};

export function readBookingList(response) {
  // TODO(C-08): matches the PR #129 draft (data array); re-check once #129 merges.
  if (!Array.isArray(response?.data)) throw new Error('Danh sách đặt vé không hợp lệ.');

  // TODO(C-08): matches the PR #129 draft (pagination: page, limit, total, totalPages); re-check once #129 merges.
  const pagination = response.pagination;
  const hasPagination = [pagination?.page, pagination?.limit, pagination?.total, pagination?.totalPages]
    .every((value) => Number.isSafeInteger(value) && value >= 0)
    && pagination.page > 0 && pagination.limit > 0;
  return { bookings: response.data, pagination: hasPagination ? pagination : null };
}
