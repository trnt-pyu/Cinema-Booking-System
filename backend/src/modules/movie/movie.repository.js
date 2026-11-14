import { db as defaultDb } from '../../config/db.js';

export class MovieRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async findMany({ page = 1, limit = 10, status, genre, format, cinemaId, date, q } = {}) {
    const query = this.db('movies');

    if (q) {
      query.whereILike('movies.title', `%${q}%`);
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

    if (cinemaId) {
      query.whereExists(function () {
        this.select('*')
          .from('showtimes')
          .join('rooms', 'rooms.id', 'showtimes.room_id')
          .whereRaw('showtimes.movie_id = movies.id')
          .where('rooms.cinema_id', cinemaId);
      });
    }

    if (date) {
      query.whereExists(function () {
        this.select('*')
          .from('showtimes')
          .whereRaw('showtimes.movie_id = movies.id')
          .whereRaw('showtimes.starts_at::date = ?', [date]);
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
      .offset(offset)
      .limit(limit);

    return { rows, total };
  }

  async search({ q, limit = 5 }) {
    return this.db('movies')
      .select('id', 'title', 'duration_minutes', 'poster_url', 'rating', 'format', 'status')
      .whereILike('title', `%${q}%`)
      .orderBy('title', 'asc')
      .limit(limit);
  }

  async findById(id) {
    return this.db('movies').where({ id }).first();
  }

  async findShowtimesByMovieId(movieId) {
    try {
      return await this.db('showtimes')
        .join('rooms', 'rooms.id', 'showtimes.room_id')
        .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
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

    const [updated] = await this.db('movies').where({ id }).update(updatePayload).returning('*');
    return updated;
  }

  async delete(id) {
    return this.db('movies').where({ id }).del();
  }
}
