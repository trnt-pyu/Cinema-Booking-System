import { request } from '../auth/auth.api.js';
export async function allCinemas() {
  const first = await cinemaApi.cinemas(1);
  const pages = await Promise.all(Array.from({ length: Math.max(0, first.pagination.totalPages - 1) }, (_, index) => cinemaApi.cinemas(index + 2)));
  return [first, ...pages].flatMap((page) => page.data);
}
export const cinemaApi = {
  cinemas: (page = 1, { limit = 10, q } = {}) => {
    const keyword = q?.trim();
    const search = keyword ? `&q=${encodeURIComponent(keyword)}` : '';
    return request(`/cinemas?page=${page}&limit=${limit}${search}`, { raw: true });
  },
  saveCinema: (id, payload, token) => request(id ? `/cinemas/${id}` : '/cinemas', { method: id ? 'PATCH' : 'POST', body: payload, token }),
  removeCinema: (id, token) => request(`/cinemas/${id}`, { method: 'DELETE', token }),
  rooms: (cinemaId) => request(`/cinemas/${cinemaId}/rooms`),
  saveRoom: (cinemaId, id, payload, token) => request(id ? `/rooms/${id}` : `/cinemas/${cinemaId}/rooms`, { method: id ? 'PATCH' : 'POST', body: payload, token }),
  removeRoom: (id, token) => request(`/rooms/${id}`, { method: 'DELETE', token }),
  seats: (roomId) => request(`/rooms/${roomId}/seats`),
  saveSeats: (roomId, seats, token) => request(`/rooms/${roomId}/seats`, { method: 'PUT', body: { seats }, token }),
};
