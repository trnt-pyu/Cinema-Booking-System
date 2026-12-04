import { beforeEach, describe, expect, it } from 'vitest';
import { CinemaService } from '../src/modules/cinema/cinema.service.js';

const cinemaId = 'cinema-1';
const roomId = 'room-1';
const missing = { code: 'RESOURCE_NOT_FOUND', status: 404 };
const conflict = { code: 'RESOURCE_IN_USE', status: 409 };
const constraintError = (code) => Object.assign(new Error('Constraint violation'), { code });

function createRepository() {
  const cinemas = new Map();
  const rooms = new Map();
  const seatsByRoom = new Map();
  const references = new Set();
  const roomsForCinema = (id) => [...rooms.values()].filter((room) => room.cinema_id === id);

  function saveRoom(id, row) {
    if (roomsForCinema(row.cinema_id).some((room) => room.id !== id && room.name === row.name)) {
      throw constraintError('23505');
    }
    rooms.set(id, row);
    return row;
  }

  return {
    references,
    async findCinemas({ page = 1, limit = 10 }) {
      const rows = [...cinemas.values()];
      const start = (page - 1) * limit;
      return { rows: rows.slice(start, start + limit), total: rows.length };
    },
    async findCinemaById(id) { return cinemas.get(id); },
    async createCinema(data) {
      const id = `cinema-${cinemas.size + 1}`;
      const row = { id, ...data, internal: true };
      cinemas.set(id, row);
      return row;
    },
    async updateCinema(id, data) {
      const row = { ...cinemas.get(id), ...data };
      cinemas.set(id, row);
      return row;
    },
    async countRooms(id) { return roomsForCinema(id).length; },
    async deleteCinema(id) {
      if (references.has(id)) throw constraintError('23503');
      cinemas.delete(id);
    },
    async findRoomsByCinema(id) { return roomsForCinema(id); },
    async findRoomById(id) { return rooms.get(id); },
    async createRoom(data) {
      const id = `room-${rooms.size + 1}`;
      return saveRoom(id, { id, ...data });
    },
    async updateRoom(id, data) { return saveRoom(id, { ...rooms.get(id), ...data }); },
    async deleteRoomWithSeats(id) {
      if (references.has(id)) throw constraintError('23503');
      rooms.delete(id);
      seatsByRoom.delete(id);
    },
    async findSeatsByRoom(id) { return seatsByRoom.get(id) ?? []; },
    async replaceSeats(id, seats) {
      if (references.has(id)) throw constraintError('23503');
      const reservedIds = new Set([...seatsByRoom.entries()]
        .filter(([existingRoomId]) => existingRoomId !== id)
        .flatMap(([, rows]) => rows.map((row) => row.id)));
      if (seats.some((seat) => reservedIds.has(seat.id))) throw constraintError('23505');
      const rows = seats.map((seat) => ({
        id: seat.id,
        room_id: id,
        row_label: seat.rowLabel,
        seat_number: String(seat.seatNumber),
        seat_type: seat.seatType,
        couple_pair_id: seat.couplePairId,
      }));
      seatsByRoom.set(id, rows);
      return rows;
    },
  };
}

describe('CinemaService', () => {
  let repository;
  let service;

  beforeEach(() => {
    repository = createRepository();
    service = new CinemaService(repository);
  });

  it.each([
    ['getCinema', [cinemaId]],
    ['updateCinema', [cinemaId, { name: 'Renamed' }]],
    ['deleteCinema', [cinemaId]],
    ['listRooms', [cinemaId]],
    ['createRoom', [cinemaId, { name: 'Screen 1' }]],
    ['updateRoom', [roomId, { name: 'Renamed' }]],
    ['deleteRoom', [roomId]],
    ['listSeats', [roomId]],
    ['replaceSeats', [roomId, []]],
  ])('%s returns 404 for a missing resource', async (method, args) => {
    await expect(service[method](...args)).rejects.toMatchObject(missing);
  });

  it('creates, reads, updates, lists and deletes cinemas as public DTOs', async () => {
    const original = { id: cinemaId, name: 'Central Cinema', address: null };
    expect(await service.createCinema({ name: original.name })).toEqual({ data: original });
    expect(await service.getCinema(cinemaId)).toEqual({ data: original });

    const updated = { ...original, address: '10 Main Street' };
    expect(await service.updateCinema(cinemaId, { address: updated.address })).toEqual({ data: updated });
    const other = (await service.createCinema({ name: 'West Cinema' })).data;
    expect(await service.listCinemas({})).toEqual({
      data: [updated, other],
      pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
    });
    expect(await service.listCinemas({ page: 2, limit: 1 })).toEqual({
      data: [other],
      pagination: { page: 2, limit: 1, total: 2, totalPages: 2 },
    });

    expect(await service.deleteCinema(cinemaId)).toEqual({ data: { message: 'Đã xóa cụm rạp thành công.' } });
    await expect(service.getCinema(cinemaId)).rejects.toMatchObject(missing);
  });

  describe('with a cinema', () => {
    beforeEach(async () => { await service.createCinema({ name: 'Central Cinema' }); });

    it('creates, updates, lists and deletes rooms as public DTOs', async () => {
      const room = { id: roomId, cinemaId, name: 'Screen 1' };
      expect(await service.createRoom(cinemaId, { name: room.name })).toEqual({ data: room });
      const updated = { ...room, name: 'Screen A' };
      expect(await service.updateRoom(roomId, { name: updated.name })).toEqual({ data: updated });
      expect(await service.listRooms(cinemaId)).toEqual({ data: [updated] });
      expect(await service.deleteRoom(roomId)).toEqual({ data: { message: 'Đã xóa phòng chiếu thành công.' } });
      expect(await service.listRooms(cinemaId)).toEqual({ data: [] });
    });

    it('blocks deleting a cinema with rooms', async () => {
      const room = (await service.createRoom(cinemaId, { name: 'Screen 1' })).data;
      await expect(service.deleteCinema(cinemaId)).rejects.toMatchObject(conflict);
      expect(await service.listRooms(cinemaId)).toEqual({ data: [room] });
    });

    it('reports a conflict when a cinema is still referenced after checking for rooms', async () => {
      repository.references.add(cinemaId);
      await expect(service.deleteCinema(cinemaId)).rejects.toMatchObject(conflict);
      expect((await service.getCinema(cinemaId)).data.id).toBe(cinemaId);
    });

    it('reports duplicate room names on both create and update', async () => {
      const room = (await service.createRoom(cinemaId, { name: 'Screen 1' })).data;
      await expect(service.createRoom(cinemaId, { name: room.name })).rejects.toMatchObject(conflict);
      const other = (await service.createRoom(cinemaId, { name: 'Screen 2' })).data;
      await expect(service.updateRoom(other.id, { name: room.name })).rejects.toMatchObject(conflict);
      expect(await service.listRooms(cinemaId)).toEqual({ data: [room, other] });
    });

    it('reports a conflict when a room is referenced during deletion', async () => {
      const room = (await service.createRoom(cinemaId, { name: 'Screen 1' })).data;
      repository.references.add(room.id);
      await expect(service.deleteRoom(room.id)).rejects.toMatchObject(conflict);
      expect(await service.listRooms(cinemaId)).toEqual({ data: [room] });
    });

    it('replaces and clears seats, mapping database values to seat DTOs', async () => {
      await service.createRoom(cinemaId, { name: 'Screen 1' });
      const seat = { id: 'seat-1', rowLabel: 'A', seatNumber: 1, seatType: 'standard' };
      const first = { ...seat, roomId, couplePairId: null };
      expect(await service.replaceSeats(roomId, [seat])).toEqual({ data: [first] });
      const second = { ...seat, id: 'seat-2', seatNumber: 2 };
      const replacement = { data: [{ ...second, roomId, couplePairId: null }] };
      expect(await service.replaceSeats(roomId, [second])).toEqual(replacement);
      expect(await service.listSeats(roomId)).toEqual(replacement);
      expect(await service.replaceSeats(roomId, [])).toEqual({ data: [] });
      expect(await service.listSeats(roomId)).toEqual({ data: [] });
    });

    it('preserves the seat layout when replacement fails a reference or ID constraint', async () => {
      await service.createRoom(cinemaId, { name: 'Screen 1' });
      const other = (await service.createRoom(cinemaId, { name: 'Screen 2' })).data;
      const seat = { id: 'seat-1', rowLabel: 'A', seatNumber: 1, seatType: 'standard' };
      const existing = await service.replaceSeats(roomId, [seat]);
      const otherSeat = { ...seat, id: 'seat-2' };
      await service.replaceSeats(other.id, [otherSeat]);

      await expect(service.replaceSeats(roomId, [otherSeat])).rejects.toMatchObject({
        ...conflict, message: 'ID ghế đã tồn tại.',
      });
      repository.references.add(roomId);
      await expect(service.replaceSeats(roomId, [])).rejects.toMatchObject({
        ...conflict, message: 'Không thể thay đổi ghế đang được tham chiếu.',
      });
      expect(await service.listSeats(roomId)).toEqual(existing);
    });
  });
});
