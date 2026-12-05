const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

async function bookingRequest(path, { method = 'GET', body, token, headers = {}, includePagination = false } = {}) {
  const response = await fetch(`${baseURL}${path}`, {
    method,
    cache: method === 'GET' ? 'no-store' : undefined,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error?.message || `HTTP ${response.status}`);
    error.code = result.error?.code;
    error.status = response.status;
    throw error;
  }
  return includePagination
    ? { data: result.data, pagination: result.pagination }
    : result.data;
}

export { getShowtimeSeats } from './seat-map.api.js';

export const getProducts = () => bookingRequest('/products');

export const createBooking = (payload, token, idempotencyKey) =>
  bookingRequest('/bookings', {
    method: 'POST',
    body: payload,
    token,
    headers: { 'Idempotency-Key': idempotencyKey },
  });

export const processPayment = ({
  bookingId,
  simulateOutcome,
  token,
  guestCheckoutToken,
  idempotencyKey,
}) => bookingRequest('/payments/process', {
  method: 'POST',
  token,
  headers: {
    'Idempotency-Key': idempotencyKey,
    ...(guestCheckoutToken ? { 'X-Guest-Checkout-Token': guestCheckoutToken } : {}),
  },
  body: {
    bookingId,
    paymentMethod: 'simulator_card',
    simulateOutcome,
  },
});

export const getCustomerBookings = (token, { page = 1, limit = 10 } = {}) =>
  bookingRequest(`/bookings/me?page=${page}&limit=${limit}`, { token, includePagination: true });
