import { request } from '../auth/auth.api.js';
export const cinemaApi = {
  cinemas: (page = 1) => request(`/cinemas?page=${page}&limit=10`, { raw: true }),
  saveCinema: (id, payload, token) => request(id ? `/cinemas/${id}` : '/cinemas', { method: id ? 'PATCH' : 'POST', body: payload, token }),
  removeCinema: (id, token) => request(`/cinemas/${id}`, { method: 'DELETE', token }),
  rooms: (cinemaId) => request(`/cinemas/${cinemaId}/rooms`),
  saveRoom: (cinemaId, id, payload, token) => request(id ? `/rooms/${id}` : `/cinemas/${cinemaId}/rooms`, { method: id ? 'PATCH' : 'POST', body: payload, token }),
  removeRoom: (id, token) => request(`/rooms/${id}`, { method: 'DELETE', token }),
  seats: (roomId) => request(`/rooms/${roomId}/seats`),
  saveSeats: (roomId, seats, token) => request(`/rooms/${roomId}/seats`, { method: 'PUT', body: { seats }, token }),
};
