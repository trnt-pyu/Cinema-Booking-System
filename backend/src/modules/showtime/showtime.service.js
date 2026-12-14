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
 * Manager chỉ được thao tác trên rạp đang được phân công.
 * Admin (hoặc lời gọi nội bộ không có actor) không bị giới hạn.
 */
function assertCinemaScope(actor, cinemaId) {
  if (!actor || actor.role !== 'manager') return;
  if (!cinemaId || !(actor.cinemaIds ?? [actor.cinemaId]).includes(cinemaId)) {
    throw forbiddenScope();
  }
}

export class ShowtimeService {
  constructor(repository) {
    this.repo = repository;
    this.roomLocks = new Map();
  }

  /**
   * Tuần tự hóa các thao tác ghi suất chiếu theo từng phòng:
   * - Dùng DB row-level lock (`SELECT ... FOR UPDATE` trên bảng `rooms`) khi repo hỗ trợ.
   * - Kết hợp hàng đợi lock trong tiến trình để chống race condition khi các request đến đồng thời.
   */
  async runSerializedForRoom(roomId, task) {
    const prev = this.roomLocks.get(roomId) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => current);
    this.roomLocks.set(roomId, tail);

    await prev;
    try {
      if (typeof this.repo.withRoomLock === 'function') {
        return await this.repo.withRoomLock(roomId, task);
      }
      return await task(null);
    } finally {
      release();
      if (this.roomLocks.get(roomId) === tail) {
        this.roomLocks.delete(roomId);
      }
    }
  }

  async assertNoOverlap(params, trx = null) {
    const conflict = await this.repo.checkOverlap(params, trx);
    if (conflict) {
      const error = new Error('Suất chiếu bị trùng thời gian với suất chiếu khác trong cùng phòng.');
      error.code = 'SHOWTIME_OVERLAP';
      error.status = 409;
      throw error;
    }
  }

  async listManagementShowtimes(filters, actor) {
    if (!actor || !['admin', 'manager'].includes(actor.role)) throw forbiddenScope();
    const cinemaIds = actor.role === 'manager'
      ? (actor.cinemaIds ?? (actor.cinemaId ? [actor.cinemaId] : []))
      : undefined;
    if (cinemaIds && (!cinemaIds.length || (filters.cinemaId && !cinemaIds.includes(filters.cinemaId)))) {
      throw forbiddenScope();
    }
    return this.listShowtimes({ ...filters, cinemaIds, includeArchived: true });
  }

  async listShowtimes(filters = {}) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 100;
    const { rows, prices, total } = await this.repo.findMany({ ...filters, page, limit });
    const resolvedTotal = Number.isInteger(total) ? total : rows.length;
    const pricesByShowtime = {};
    for (const p of prices) {
      if (!pricesByShowtime[p.showtime_id]) {
        pricesByShowtime[p.showtime_id] = [];
      }
      pricesByShowtime[p.showtime_id].push(p);
    }

    return {
      data: rows.map((r) => ({ ...toShowtimeDto(r, pricesByShowtime[r.id] || []),
        ...(filters.includeArchived ? { movieArchived: Boolean(r.movie_archived_at) } : {}),
      })),
      pagination: {
        page,
        limit,
        total: resolvedTotal,
        totalPages: resolvedTotal === 0 ? 0 : Math.ceil(resolvedTotal / limit),
      },
    };
  }

  async getShowtimeDetail(id) {
    const result = await this.repo.findById(id, { publicOnly: true });
    if (!result || !result.row || result.row.movie_archived_at) {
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
    let movie = await this.repo.findMovieById(payload.movieId);
    if (!movie || movie.archived_at) {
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
    let seats;

    const showtimeData = {
      movie_id: payload.movieId,
      room_id: payload.roomId,
      starts_at: startsAtDate,
      ends_at: endsAtDate,
      cleaning_buffer_minutes: bufferMinutes,
      status: payload.status || 'draft',
    };

    const { row, prices } = await this.runSerializedForRoom(payload.roomId, async (trx) => {
      if (trx) {
        movie = await this.repo.lockScreeningInputs(trx, payload.movieId);
        showtimeData.ends_at = new Date(startsAtDate.getTime() + movie.duration_minutes * 60_000);
      }
      seats = await this.repo.findSeatsByRoomId(payload.roomId, trx);
      await this.assertNoOverlap({
        roomId: payload.roomId,
        startsAt: startsAtDate,
        endsAt: showtimeData.ends_at,
        bufferMinutes,
      }, trx);

      return this.repo.createShowtimeWithSeatsAndPrices({
        showtimeData,
        seats: seats || [],
        prices: payload.prices || [],
      }, trx);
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

    if (existing.row.status === 'started' || existing.row.status === 'completed') {
      const error = new Error(`Không thể chỉnh sửa suất chiếu đang ở trạng thái "${existing.row.status}".`);
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }

    const movieId = payload.movieId || existing.row.movie_id;
    const roomId = payload.roomId || existing.row.room_id;
    const roomChanged = Boolean(payload.roomId && payload.roomId !== existing.row.room_id);

    if (roomChanged && existing.row.status !== 'draft') {
      const error = new Error(
        `Không thể đổi phòng chiếu khi suất chiếu đang ở trạng thái "${existing.row.status}". `
        + 'Chỉ được phép đổi phòng khi suất chiếu ở trạng thái bản nháp (draft) và chưa có ghế giữ/đặt.',
      );
      error.code = 'ROOM_CHANGE_NOT_ALLOWED';
      error.status = 409;
      throw error;
    }
    if (existing.row.movie_archived_at && movieId !== existing.row.movie_id) {
      const error = new Error('Không thể thay đổi phim của suất chiếu đã lưu trữ.');
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }
    let movie = await this.repo.findMovieById(movieId);
    if (!movie || (movie.archived_at && movieId !== existing.row.movie_id)) {
      const error = new Error('Phim không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    let nextRoomSeats = null;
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

    const updateData = {
      starts_at: startsAtDate,
      ends_at: endsAtDate,
      room_id: roomId,
      movie_id: movieId,
      cleaning_buffer_minutes: bufferMinutes,
    };

    const updated = await this.runSerializedForRoom(roomId, async (trx) => {
      if (trx) {
        movie = await this.repo.lockScreeningInputs(trx, movieId, existing.row);
        updateData.ends_at = new Date(startsAtDate.getTime() + movie.duration_minutes * 60_000);
      }
      if (movieId !== existing.row.movie_id && (existing.row.status !== 'draft' ||
          await this.repo.hasActiveSeatsOrBookings(id, trx))) {
        throw Object.assign(new Error('Chỉ đổi phim của suất nháp chưa có giao dịch.'), {
          status: 409, code: 'MOVIE_CHANGE_NOT_ALLOWED',
        });
      }
      if (roomChanged && typeof this.repo.findSeatsByRoomId === 'function') {
        nextRoomSeats = await this.repo.findSeatsByRoomId(payload.roomId, trx);
      }
      if (roomChanged && typeof this.repo.hasActiveSeatsOrBookings === 'function') {
        const hasProtectedSeats = await this.repo.hasActiveSeatsOrBookings(id, trx);
        if (hasProtectedSeats) {
          const error = new Error(
            'Không thể đổi phòng chiếu vì suất chiếu đã có ghế đang được giữ hoặc đã có đơn đặt chỗ.',
          );
          error.code = 'ROOM_CHANGE_NOT_ALLOWED';
          error.status = 409;
          throw error;
        }
      }

      await this.assertNoOverlap({
        roomId,
        startsAt: startsAtDate,
        endsAt: updateData.ends_at,
        bufferMinutes,
        excludeId: id,
      }, trx);

      const saved = await this.repo.update(id, updateData, trx);
      if (roomChanged && typeof this.repo.replaceShowtimeSeats === 'function') {
        await this.repo.replaceShowtimeSeats(id, nextRoomSeats || [], trx);
      }
      return saved;
    });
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
    if (currentIndex === -1 || nextIndex !== currentIndex + 1) {
      const expectedNext = currentIndex >= 0 && currentIndex + 1 < SHOWTIME_STATUS_FLOW.length
        ? SHOWTIME_STATUS_FLOW[currentIndex + 1]
        : null;
      const error = new Error(
        expectedNext
          ? `Không thể chuyển trạng thái suất chiếu từ "${existing.row.status}" sang "${status}". `
            + `Trạng thái hợp lệ tiếp theo là "${expectedNext}" (luồng: draft → on_sale → started → completed).`
          : `Suất chiếu đang ở trạng thái cuối "${existing.row.status}" và không thể chuyển tiếp.`,
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }

    if (status === 'on_sale' && existing.row.movie_archived_at) {
      const error = new Error('Không thể mở bán suất chiếu của phim đã lưu trữ.');
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }

    const updated = await this.repo.updateStatus(id, status, existing.row.status, existing.row);
    if (!updated) {
      const error = new Error(
        `Trạng thái suất chiếu đã bị thay đổi bởi yêu cầu khác; không thể chuyển sang "${status}".`,
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 422;
      throw error;
    }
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
