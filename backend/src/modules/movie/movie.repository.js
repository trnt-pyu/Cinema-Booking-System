import { excludeFoundation } from '../cinema/discovery.js';
import { db as defaultDb } from '../../config/db.js';
import { requireVietnamDayBounds } from '../../utils/vietnam-time.js';

function applySearchFilter(builder, term) {
  const pattern = `%${term}%`;
  builder.where(function () {
    this.whereILike('movies.title', pattern)
      .orWhereILike('movies.genre', pattern)
      .orWhereILike('movies.director', pattern)
      .orWhereILike('movies.cast', pattern);
  });
}

const TIME_SLOT_CONDITIONS = {
  morning: "EXTRACT(HOUR FROM (showtimes.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) < 12",
  afternoon: "EXTRACT(HOUR FROM (showtimes.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) >= 12 AND EXTRACT(HOUR FROM (showtimes.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) < 18",
  evening: "EXTRACT(HOUR FROM (showtimes.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) >= 18",
};

export class MovieRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async findMany({ page = 1, limit = 10, status, genre, format, cinemaId, date, timeSlot, q } = {}) {
    const query = this.db('movies').whereNull('movies.archived_at');

    if (q) {
      applySearchFilter(query, q);
    }

    if (status) {
      query.where('movies.status', status);
    }

    if (genre) {
      query.whereILike('movies.genre', `%${genre}%`);
    }

    if (format) {
      query.where('movies.format', format);
    }

    if (cinemaId || date || timeSlot) {
      const dayBounds = date ? requireVietnamDayBounds(date, 'date') : null;
      const timeSlotSql = timeSlot ? TIME_SLOT_CONDITIONS[timeSlot] : null;
      query.whereExists(function () {
        const sub = this.select('*')
          .from('showtimes')
          .whereRaw('showtimes.movie_id = movies.id')
          .where('showtimes.status', 'on_sale');

        const hideFixture = process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE === '1';
        if (cinemaId || hideFixture) sub.join('rooms', 'rooms.id', 'showtimes.room_id');
        if (cinemaId) sub.where('rooms.cinema_id', cinemaId);
        if (hideFixture) excludeFoundation(sub.join('cinemas', 'cinemas.id', 'rooms.cinema_id'));

        if (dayBounds) {
          sub.where('showtimes.starts_at', '>=', dayBounds.startIso)
            .andWhere('showtimes.starts_at', '<', dayBounds.nextStartIso);
        }

        if (timeSlotSql) {
          sub.whereRaw(timeSlotSql);
        }
      });
    }

    // Count tổng số bản ghi
    const countResult = await query.clone().count({ count: '*' }).first();
    const total = Number(countResult?.count || 0);

    // Lấy dữ liệu phân trang
    const offset = (page - 1) * limit;
    const rows = await query
      .clone()
      .select('movies.*')
      .orderBy('movies.created_at', 'desc')
      .orderBy('movies.title', 'asc')
      .orderBy('movies.id', 'asc')
      .offset(offset)
      .limit(limit);

    return { rows, total };
  }

  async search({ q, limit = 5 }) {
    const query = this.db('movies')
      .whereNull('movies.archived_at')
      .select('id', 'title', 'duration_minutes', 'poster_url', 'rating', 'format', 'genre', 'status');
    applySearchFilter(query, q);
    return query
      .orderBy('title', 'asc')
      .limit(limit);
  }

  async findById(id) {
    return this.db('movies').where({ id }).whereNull('archived_at').first();
  }

  async findShowtimesByMovieId(movieId) {
    try {
      return await this.db('showtimes')
        .join('rooms', 'rooms.id', 'showtimes.room_id')
        .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
        .modify(excludeFoundation)
        .where('showtimes.movie_id', movieId)
        .where('showtimes.status', 'on_sale')
        .select(
          'showtimes.id as showtime_id',
          'showtimes.starts_at',
          'showtimes.ends_at',
          'showtimes.status',
          'rooms.id as room_id',
          'rooms.name as room_name',
          'cinemas.id as cinema_id',
          'cinemas.name as cinema_name',
        )
        .orderBy('showtimes.starts_at', 'asc');
    } catch {
      return [];
    }
  }

  async create(data) {
    const [created] = await this.db('movies').insert(data).returning('*');
    return created;
  }

  async update(id, data) {
    const updatePayload = { ...data };
    try {
      updatePayload.updated_at = this.db.fn.now();
    } catch {
      updatePayload.updated_at = new Date();
    }

    const [updated] = await this.db('movies').where({ id }).whereNull('archived_at').update(updatePayload).returning('*');
    return updated;
  }

  async countShowtimesByMovieId(movieId) {
    const row = await this.db('showtimes')
      .where({ movie_id: movieId })
      .count({ count: '*' })
      .first();
    return Number(row?.count || 0);
  }

  async delete(id) {
    return this.db('movies').where({ id }).whereNull('archived_at').del();
  }
}
