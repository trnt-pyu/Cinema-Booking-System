import { db as defaultDb } from '../../config/db.js';

export class CinemaRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async findCinemas({ page = 1, limit = 10, q } = {}) {
    const query = this.db('cinemas');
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

  async findCinemaById(id) {
    return this.db('cinemas').where({ id }).first();
  }

  async createCinema(data) {
    const [created] = await this.db('cinemas').insert(data).returning('*');
    return created;
  }

  async updateCinema(id, data) {
    const [updated] = await this.db('cinemas').where({ id }).update({
      ...data,
      updated_at: new Date(),
    }).returning('*');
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

  async findRoomById(id) {
    return this.db('rooms').where({ id }).first();
  }

  async createRoom(data) {
    const [created] = await this.db('rooms').insert(data).returning('*');
    return created;
  }

  async updateRoom(id, data) {
    const [updated] = await this.db('rooms').where({ id }).update({
      ...data,
      updated_at: new Date(),
    }).returning('*');
    return updated;
  }

  async deleteRoomWithSeats(id) {
    return this.db.transaction(async (trx) => {
      await trx('seats').where({ room_id: id }).del();
      return trx('rooms').where({ id }).del();
    });
  }

  async hasShowtimes(roomId) {
    const row = await this.db('showtimes').where({ room_id: roomId }).count({ count: '*' }).first();
    return Number(row?.count || 0) > 0;
  }

  async findSeatsByRoom(roomId) {
    return this.db('seats').where({ room_id: roomId })
      .orderBy('row_label', 'asc')
      .orderBy('seat_number', 'asc');
  }

  async replaceSeats(roomId, seats) {
    return this.db.transaction(async (trx) => {
      await trx('seats').where({ room_id: roomId }).del();
      if (seats.length === 0) return [];
      const rows = seats.map((seat) => ({
        room_id: roomId,
        row_label: seat.rowLabel,
        seat_number: seat.seatNumber,
        seat_type: seat.seatType,
      }));
      return trx('seats').insert(rows).returning('*');
    });
  }
}
