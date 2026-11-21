import { toShowtimeDto, toPriceDto } from './showtime.mapper.js';

// Luồng vận hành suất chiếu: chỉ được tiến về phía trước.
export const SHOWTIME_STATUS_FLOW = ['draft', 'on_sale', 'started', 'completed'];

function forbiddenScope() {
  const error = new Error('Quản lý chỉ được phép thao tác suất chiếu thuộc cụm rạp được phân công.');
  error.code = 'FORBIDDEN_CINEMA_SCOPE';
  error.status = 403;
  return error;
}

/**
 * Manager chỉ được thao tác trên rạp có cinemaId trùng với JWT.
 * Admin (hoặc lời gọi nội bộ không có actor) không bị giới hạn.
 */
function assertCinemaScope(actor, cinemaId) {
  if (!actor || actor.role !== 'manager') return;
  if (!actor.cinemaId || !cinemaId || actor.cinemaId !== cinemaId) {
    throw forbiddenScope();
  }
}

export class ShowtimeService {
  constructor(repository) {
    this.repo = repository;
  }

  async listShowtimes(filters) {
    const { rows, prices } = await this.repo.findMany(filters);
    const pricesByShowtime = {};
    for (const p of prices) {
      if (!pricesByShowtime[p.showtime_id]) {
        pricesByShowtime[p.showtime_id] = [];
      }
      pricesByShowtime[p.showtime_id].push(p);
    }

    return {
      data: rows.map((r) => toShowtimeDto(r, pricesByShowtime[r.id] || [])),
    };
  }

  async getShowtimeDetail(id) {
    const result = await this.repo.findById(id);
    if (!result || !result.row) {
      const error = new Error('Suất chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    return {
      data: toShowtimeDto(result.row, result.prices || []),
    };
  }

  async createShowtime(payload, actor) {
    const movie = await this.repo.findMovieById(payload.movieId);
    if (!movie) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const room = await this.repo.findRoomById(payload.roomId);
    if (!room) {
      const error = new Error('Phòng chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    assertCinemaScope(actor, room.cinema_id);

    const startsAtDate = new Date(payload.startsAt);
    const durationMinutes = Number(movie.duration_minutes);
    const endsAtDate = new Date(startsAtDate.getTime() + durationMinutes * 60 * 1000);
    const bufferMinutes = payload.cleaningBufferMinutes ?? 15;

    // Check overlap conflict in the same room
    const conflict = await this.repo.checkOverlap({
      roomId: payload.roomId,
      startsAt: startsAtDate,
      endsAt: endsAtDate,
      bufferMinutes,
    });

    if (conflict) {
      const error = new Error('Suất chiếu mới bị trùng thời gian với suất chiếu khác trong cùng phòng.');
      error.code = 'SHOWTIME_OVERLAP';
      error.status = 409;
      throw error;
    }

    const seats = await this.repo.findSeatsByRoomId(payload.roomId);

    const showtimeData = {
      movie_id: payload.movieId,
      room_id: payload.roomId,
      starts_at: startsAtDate,
      ends_at: endsAtDate,
      cleaning_buffer_minutes: bufferMinutes,
      status: payload.status || 'draft',
    };

    const { row, prices } = await this.repo.createShowtimeWithSeatsAndPrices({
      showtimeData,
      seats: seats || [],
      prices: payload.prices || [],
    });

    const enrichedRow = {
      ...row,
      movie_title: movie.title,
      room_name: room.name,
      cinema_name: room.cinema_name,
    };

    return {
      data: toShowtimeDto(enrichedRow, prices),
    };
  }

  async updateShowtime(id, payload, actor) {
    const existing = await this.repo.findById(id);
    if (!existing || !existing.row) {
      const error = new Error('Suất chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    assertCinemaScope(actor, existing.row.cinema_id);

    const movieId = payload.movieId || existing.row.movie_id;
    const roomId = payload.roomId || existing.row.room_id;
    const movie = await this.repo.findMovieById(movieId);
    if (!movie) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (payload.roomId) {
      const room = await this.repo.findRoomById(payload.roomId);
      if (!room) {
        const error = new Error('Phòng chiếu không tồn tại.');
        error.code = 'RESOURCE_NOT_FOUND';
        error.status = 404;
        throw error;
      }
      // Không cho Manager chuyển suất chiếu sang phòng của rạp khác.
      assertCinemaScope(actor, room.cinema_id);
    }

    const durationMinutes = Number(movie.duration_minutes || 100);

    const startsAtDate = payload.startsAt ? new Date(payload.startsAt) : new Date(existing.row.starts_at);
    const endsAtDate = new Date(startsAtDate.getTime() + durationMinutes * 60 * 1000);
    const bufferMinutes = payload.cleaningBufferMinutes ?? Number(existing.row.cleaning_buffer_minutes ?? 15);

    const conflict = await this.repo.checkOverlap({
      roomId,
      startsAt: startsAtDate,
      endsAt: endsAtDate,
      bufferMinutes,
      excludeId: id,
    });

    if (conflict) {
      const error = new Error('Suất chiếu bị trùng thời gian với suất chiếu khác trong cùng phòng.');
      error.code = 'SHOWTIME_OVERLAP';
      error.status = 409;
      throw error;
    }

    const updateData = {
      starts_at: startsAtDate,
      ends_at: endsAtDate,
      room_id: roomId,
      movie_id: movieId,
      cleaning_buffer_minutes: bufferMinutes,
    };

    const updated = await this.repo.update(id, updateData);
    const enrichedRow = {
      ...existing.row,
      ...updated,
      movie_title: movie?.title || existing.row.movie_title,
    };

    return {
      data: toShowtimeDto(enrichedRow, existing.prices),
    };
  }

  async updateShowtimeStatus(id, status, actor) {
    const existing = await this.repo.findById(id);
    if (!existing || !existing.row) {
      const error = new Error('Suất chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    assertCinemaScope(actor, existing.row.cinema_id);

    const currentIndex = SHOWTIME_STATUS_FLOW.indexOf(existing.row.status);
    const nextIndex = SHOWTIME_STATUS_FLOW.indexOf(status);
    if (currentIndex !== -1 && nextIndex <= currentIndex) {
      const error = new Error(
        `Không thể chuyển trạng thái suất chiếu từ "${existing.row.status}" sang "${status}". `
        + 'Luồng hợp lệ: draft → on_sale → started → completed.',
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }

    const updated = await this.repo.updateStatus(id, status);
    const enrichedRow = {
      ...existing.row,
      ...updated,
      status,
    };

    return {
      data: toShowtimeDto(enrichedRow, existing.prices),
    };
  }

  async listPrices(filters) {
    const rows = await this.repo.findPrices(filters);
    return {
      data: (rows || []).map(toPriceDto),
    };
  }

  async createPrice(payload, actor) {
    const existing = await this.repo.findById(payload.showtimeId);
    if (!existing || !existing.row) {
      const error = new Error('Suất chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    assertCinemaScope(actor, existing.row.cinema_id);

    const created = await this.repo.createPrice({
      showtime_id: payload.showtimeId,
      seat_type: payload.seatType,
      amount_vnd: payload.amountVnd,
    });

    return {
      data: toPriceDto(created),
    };
  }

  async updatePrice(id, { amountVnd }, actor) {
    const existing = await this.repo.findPriceById(id);
    if (!existing) {
      const error = new Error('Bảng giá không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (actor?.role === 'manager') {
      const showtime = await this.repo.findById(existing.showtime_id);
      assertCinemaScope(actor, showtime?.row?.cinema_id);
    }

    const updated = await this.repo.updatePrice(id, amountVnd);
    return {
      data: toPriceDto(updated),
    };
  }
}
