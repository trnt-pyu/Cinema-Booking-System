import { excludeFoundation } from './discovery.js';
import { randomUUID } from 'node:crypto';
import { db as defaultDb } from '../../config/db.js';

export class CinemaRepository {
  constructor(database = defaultDb, { hideFoundationFixture = process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE === '1' } = {}) {
    this.db = database;
    this.hideFoundationFixture = hideFoundationFixture;
  }

  // Hide only the unchanged D1–D4 seed from discovery; preserve edited cinemas and all FK history.
  excludeFoundationFixture(query) {
    return excludeFoundation(query, this.hideFoundationFixture);
  }

  async findCinemas({ page = 1, limit = 10, q } = {}) {
    const query = this.excludeFoundationFixture(this.db('cinemas'));
    if (q) {
      query.where(function () {
        this.whereILike('name', `%${q}%`).orWhereILike('address', `%${q}%`);
      });
    }
    const countResult = await query.clone().count({ count: '*' }).first();
    const total = Number(countResult?.count || 0);
    const rows = await query.clone()
      .orderBy('name', 'asc')
      .offset((page - 1) * limit)
      .limit(limit);
    return { rows, total };
  }

  async findCinemaById(id, { discovery = false } = {}) {
    const query = this.db('cinemas').where({ id });
    return (discovery ? this.excludeFoundationFixture(query) : query).first();
  }

  async createCinema(data) {
    const [created] = await this.db('cinemas').insert(data).returning('*');
    return created;
  }

  async updateCinema(id, data) {
    const [updated] = await this.db('cinemas').where({ id }).update(data).returning('*');
    return updated;
  }

  async deleteCinema(id) {
    return this.db('cinemas').where({ id }).del();
  }

  async countRooms(cinemaId) {
    const row = await this.db('rooms').where({ cinema_id: cinemaId }).count({ count: '*' }).first();
    return Number(row?.count || 0);
  }

  async findRoomsByCinema(cinemaId) {
    return this.db('rooms').where({ cinema_id: cinemaId }).orderBy('name', 'asc');
  }

  async findRoomById(id, { discovery = false } = {}) {
    const query = this.db('rooms').where({ 'rooms.id': id });
    if (discovery && this.hideFoundationFixture) {
      this.excludeFoundationFixture(query.join('cinemas', 'cinemas.id', 'rooms.cinema_id')).select('rooms.*');
    }
    return query.first();
  }

  async createRoom(data) {
    const [created] = await this.db('rooms').insert(data).returning('*');
    return created;
  }

  async updateRoom(id, data) {
    const [updated] = await this.db('rooms').where({ id }).update(data).returning('*');
    return updated;
  }

  // Lock the room row (same lock Role B's showtime write uses) and re-check showtimes
  // inside the transaction, so a concurrent showtime cannot slip past the guard.
  async lockRoomAndAssertNoShowtimes(trx, roomId, message) {
    await trx('rooms').where({ id: roomId }).forUpdate().first();
    const row = await trx('showtimes').where({ room_id: roomId }).count({ count: '*' }).first();
    if (Number(row?.count || 0) > 0) {
      const error = new Error(message);
      error.code = 'RESOURCE_IN_USE';
      error.status = 409;
      throw error;
    }
  }

  async deleteRoomWithSeats(id) {
    return this.db.transaction(async (trx) => {
      await this.lockRoomAndAssertNoShowtimes(trx, id, 'Không thể xóa phòng đang có lịch chiếu.');
      await trx('seats').where({ room_id: id }).del();
      return trx('rooms').where({ id }).del();
    });
  }

  async findSeatsByRoom(roomId) {
    return this.db('seats').where({ room_id: roomId })
      .orderBy('row_label', 'asc')
      .orderBy('seat_number', 'asc');
  }

  async replaceSeats(roomId, seats) {
    return this.db.transaction(async (trx) => {
      await this.lockRoomAndAssertNoShowtimes(trx, roomId, 'Không thể thay đổi sơ đồ ghế của phòng đang có lịch chiếu.');
      await trx('seats').where({ room_id: roomId }).del();
      if (seats.length === 0) return [];
      const rows = seats.map((seat) => ({
        id: seat.id || randomUUID(),
        room_id: roomId,
        couple_pair_id: seat.couplePairId || null,
        row_label: seat.rowLabel,
        seat_number: seat.seatNumber,
        seat_type: seat.seatType,
      }));
      return trx('seats').insert(rows).returning('*');
    });
  }
}
