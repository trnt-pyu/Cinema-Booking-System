import { toMovieDto, toMovieDb } from './movie.mapper.js';

export class MovieService {
  constructor(repository) {
    this.repo = repository;
  }

  async listMovies(filters) {
    const { rows, total } = await this.repo.findMany(filters);
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const totalPages = Math.ceil(total / limit) || (total === 0 ? 0 : 1);

    return {
      data: rows.map(toMovieDto),
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async searchMovies({ q, limit = 5 }) {
    const rows = await this.repo.search({ q, limit });
    return {
      data: rows.map((r) => ({
        id: r.id,
        title: r.title,
        durationMinutes: Number(r.duration_minutes),
        posterUrl: r.poster_url || null,
        rating: r.rating || 'P',
        format: r.format || '2D',
        genre: r.genre || null,
        status: r.status || 'now_showing',
      })),
    };
  }

  async getMovieInfo(id) {
    const movieRow = await this.repo.findById(id);
    if (!movieRow) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    return { data: toMovieDto(movieRow) };
  }

  async getMovieDetail(id) {
    const { data } = await this.getMovieInfo(id);
    const showtimesRows = await this.repo.findShowtimesByMovieId(id);
    const showtimes = (showtimesRows || []).map((s) => ({
      showtimeId: s.showtime_id,
      cinemaId: s.cinema_id,
      cinemaName: s.cinema_name,
      roomId: s.room_id,
      roomName: s.room_name,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      status: s.status,
    }));

    return {
      data: {
        ...data,
        showtimes,
      },
    };
  }

  async createMovie(payload) {
    const dbPayload = toMovieDb(payload);
    const created = await this.repo.create(dbPayload);
    return { data: toMovieDto(created) };
  }

  async updateMovie(id, payload) {
    const existing = await this.repo.findById(id);
    if (!existing) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const dbPayload = toMovieDb(payload);
    const updated = await this.repo.update(id, dbPayload);
    if (!updated) throw Object.assign(new Error('Phim không tồn tại.'), { status: 404, code: 'RESOURCE_NOT_FOUND' });
    return { data: toMovieDto(updated) };
  }

  async deleteMovie(id) {
    const existing = await this.repo.findById(id);
    if (!existing) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (typeof this.repo.countShowtimesByMovieId === 'function') {
      const showtimeCount = await this.repo.countShowtimesByMovieId(id);
      if (showtimeCount > 0) {
        const error = new Error('Không thể xóa phim đang có suất chiếu.');
        error.code = 'RESOURCE_IN_USE';
        error.status = 409;
        throw error;
      }
    }

    try {
      await this.repo.delete(id);
    } catch (err) {
      if (err?.code === '23503') {
        const error = new Error('Không thể xóa phim đang có suất chiếu.');
        error.code = 'RESOURCE_IN_USE';
        error.status = 409;
        throw error;
      }
      throw err;
    }
    return { message: 'Đã xóa phim thành công.' };
  }
}
