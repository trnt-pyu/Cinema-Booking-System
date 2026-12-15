import { excludeFoundation } from '../cinema/discovery.js';
import { db as defaultDb } from '../../config/db.js';
import { requireVietnamDayBounds } from '../../utils/vietnam-time.js';

export class ShowtimeRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async findMany({ cinemaId, cinemaIds, movieId, date, status, page = 1, limit = 100, includeArchived = false } = {}) {
    const baseQuery = this.db('showtimes')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id');

    if (!includeArchived) excludeFoundation(baseQuery).whereNull('movies.archived_at');
    if (cinemaIds) baseQuery.whereIn('cinemas.id', cinemaIds);
    if (cinemaId) {
      baseQuery.where('cinemas.id', cinemaId);
    }
    if (movieId) {
      baseQuery.where('showtimes.movie_id', movieId);
    }
    if (status) {
      baseQuery.where('showtimes.status', status);
    }
    if (date) {
      const dayBounds = requireVietnamDayBounds(date, 'date');
      baseQuery.where('showtimes.starts_at', '>=', dayBounds.startIso)
        .andWhere('showtimes.starts_at', '<', dayBounds.nextStartIso);
    }

    const countQuery = baseQuery.clone().count({ count: 'showtimes.id' }).first();
    const dataQuery = baseQuery.clone()
      .select(
        'showtimes.*',
        'movies.title as movie_title',
        'movies.archived_at as movie_archived_at',
        'rooms.name as room_name',
        'cinemas.id as cinema_id',
        'cinemas.name as cinema_name',
      )
      .orderBy('showtimes.starts_at', 'asc')
      .orderBy('showtimes.id', 'asc')
      .offset((page - 1) * limit)
      .limit(limit);

    const [countResult, rows] = await Promise.all([countQuery, dataQuery]);
    const total = Number(countResult?.count || 0);

    const showtimeIds = rows.map((r) => r.id);
    let prices = [];
    if (showtimeIds.length > 0) {
      prices = await this.db('prices').whereIn('showtime_id', showtimeIds);
    }

    return { rows, prices, total };
  }

  async findById(id, { publicOnly = false } = {}) {
    const row = await this.db('showtimes')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .select(
        'showtimes.*',
        'movies.title as movie_title',
        'movies.archived_at as movie_archived_at',
        'rooms.name as room_name',
        'cinemas.id as cinema_id',
        'cinemas.name as cinema_name',
      )
      .where('showtimes.id', id)
      .modify(query => { if (publicOnly) excludeFoundation(query).whereNull('movies.archived_at'); })
      .first();

    if (!row) return null;

    const prices = await this.db('prices').where('showtime_id', id);
    return { row, prices };
  }

  async lockScreeningInputs(trx, movieId, existing) {
    if (existing) {
      const row = await trx('showtimes').where({ id: existing.id }).forUpdate().first();
      if (!row || ['movie_id', 'room_id', 'status'].some(key => row[key] !== existing[key])
          || +new Date(row.updated_at) !== +new Date(existing.updated_at)) {
        throw Object.assign(new Error('Suất chiếu đã thay đổi. Vui lòng tải lại.'), { status: 409, code: 'SHOWTIME_CHANGED' });
      }
    }
    const ids = existing ? [existing.movie_id, movieId] : [movieId];
    const locked = await trx('movies').whereIn('id', ids).orderBy('id').forShare();
    const movie = locked.find(row => row.id === movieId);
    if (!movie || locked.some(row => row.archived_at)) {
      throw Object.assign(new Error('Phim không còn khả dụng.'), { status: 404, code: 'RESOURCE_NOT_FOUND' });
    }
    return movie;
  }

  async findMovieById(movieId) {
    return this.db('movies').where({ id: movieId }).first();
  }

  async findRoomById(roomId) {
    return this.db('rooms')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .select('rooms.*', 'cinemas.name as cinema_name')
      .where('rooms.id', roomId)
      .first();
  }

  async findSeatsByRoomId(roomId, trx = null) {
    return (trx || this.db)('seats').where({ room_id: roomId });
  }

  async withRoomLock(roomId, callback) {
    if (typeof this.db.transaction === 'function') {
      return this.db.transaction(async (trx) => {
        // Row-level lock trên phòng chiếu để tuần tự hóa các request tạo/sửa suất chiếu đồng thời
        await trx('rooms').where({ id: roomId }).forUpdate().first();
        return callback(trx);
      });
    }
    return callback(null);
  }

  async checkOverlap({ roomId, startsAt, endsAt, bufferMinutes = 15, excludeId = null }, trx = null) {
    const conn = trx || this.db;
    const startsAtIso = startsAt instanceof Date ? startsAt.toISOString() : startsAt;
    const endsAtIso = endsAt instanceof Date ? endsAt.toISOString() : endsAt;

    const query = conn('showtimes')
      .where('room_id', roomId)
      .whereNot('status', 'cancelled')
      .whereRaw(
        '?::timestamptz < (ends_at + (cleaning_buffer_minutes || \' minutes\')::interval)',
        [startsAtIso],
      )
      .whereRaw(
        '(?::timestamptz + (? || \' minutes\')::interval) > starts_at',
        [endsAtIso, bufferMinutes],
      );

    if (excludeId) {
      query.whereNot('id', excludeId);
    }

    return query.first();
  }

  async createShowtimeWithSeatsAndPrices({ showtimeData, seats = [], prices = [] }, trx = null) {
    const runInsert = async (conn) => {
      const [createdShowtime] = await conn('showtimes').insert(showtimeData).returning('*');
      let createdPrices = [];
      if (prices.length > 0) {
        const priceRows = prices.map((p) => ({
          showtime_id: createdShowtime.id,
          seat_type: p.seatType,
          amount_vnd: p.amountVnd,
        }));
        createdPrices = await conn('prices')
          .insert(priceRows)
          .onConflict(['showtime_id', 'seat_type'])
          .merge(['amount_vnd'])
          .returning('*');
      }

      if (seats.length > 0) {
        const seatRows = seats.map((seat) => ({
          showtime_id: createdShowtime.id,
          seat_id: seat.id,
          status: 'available',
        }));
        await conn('showtime_seats').insert(seatRows).onConflict(['showtime_id', 'seat_id']).ignore();
      }

      return { row: createdShowtime, prices: createdPrices };
    };

    if (trx) {
      return runInsert(trx);
    }

    if (typeof this.db.transaction === 'function') {
      return this.db.transaction(runInsert);
    }

    // Non-transaction fallback for lightweight testing
    return runInsert(this.db);
  }

  async update(id, data, trx = null) {
    const conn = trx || this.db;
    const [updated] = await conn('showtimes').where({ id }).update({
      ...data,
      updated_at: new Date(),
    }).returning('*');
    return updated;
  }

  async hasActiveSeatsOrBookings(showtimeId, trx = null) {
    const conn = trx || this.db;
    const nonAvailableSeat = await conn('showtime_seats')
      .where({ showtime_id: showtimeId })
      .whereNot('status', 'available')
      .first('id');
    if (nonAvailableSeat) return true;

    const linkedBookingSeat = await conn('booking_seats as bs')
      .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
      .where('ss.showtime_id', showtimeId)
      .first('bs.id');
    return Boolean(linkedBookingSeat);
  }

  async replaceShowtimeSeats(showtimeId, seats = [], trx = null) {
    const conn = trx || this.db;
    await conn('showtime_seats').where({ showtime_id: showtimeId }).del();
    if (seats.length > 0) {
      const seatRows = seats.map((seat) => ({
        showtime_id: showtimeId,
        seat_id: seat.id,
        status: 'available',
      }));
      await conn('showtime_seats').insert(seatRows).onConflict(['showtime_id', 'seat_id']).ignore();
    }
  }

  async updateStatus(id, status, expectedCurrentStatus = null, expected = null) {
    const query = this.db('showtimes').where({ id });
    if (expectedCurrentStatus) {
      query.where({ status: expectedCurrentStatus });
    }
    if (expected) query.where({ movie_id: expected.movie_id, room_id: expected.room_id });
    if (status === 'on_sale') {
      const movie = this.db('movies').select('id').whereNull('archived_at').forShare();
      if (expected) movie.where({ id: expected.movie_id });
      query.whereIn('movie_id', movie);
    }
    const [updated] = await query.update({
      status,
      updated_at: new Date(),
    }).returning('*');
    return updated || null;
  }

  async findPrices({ showtimeId } = {}) {
    const query = this.db('prices')
      .join('showtimes', 'showtimes.id', 'prices.showtime_id')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .select('prices.*');
    excludeFoundation(query).whereNull('movies.archived_at');
    if (showtimeId) {
      query.where('prices.showtime_id', showtimeId);
    }
    return query.orderBy('prices.created_at', 'asc').orderBy('prices.id', 'asc');
  }

  async findPriceById(id) {
    return this.db('prices').where({ id }).first();
  }

  async createPrice(data) {
    const [created] = await this.db('prices')
      .insert(data)
      .onConflict(['showtime_id', 'seat_type'])
      .merge({ amount_vnd: data.amount_vnd })
      .returning('*');
    return created;
  }

  async updatePrice(id, amountVnd) {
    const [updated] = await this.db('prices').where({ id }).update({
      amount_vnd: amountVnd,
      updated_at: new Date(),
    }).returning('*');
    return updated;
  }
}
