import { toCinemaDto, toRoomDto, toSeatDto } from './cinema.mapper.js';

function notFound(message) {
  const error = new Error(message);
  error.code = 'RESOURCE_NOT_FOUND';
  error.status = 404;
  return error;
}

function conflict(message) {
  const error = new Error(message);
  error.code = 'RESOURCE_IN_USE';
  error.status = 409;
  return error;
}

export class CinemaService {
  constructor(repository) {
    this.repo = repository;
  }

  async listCinemas(filters) {
    const { rows, total } = await this.repo.findCinemas(filters);
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    return {
      data: rows.map(toCinemaDto),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getCinema(id) {
    const row = await this.repo.findCinemaById(id);
    if (!row) throw notFound('Cụm rạp không tồn tại.');
    return { data: toCinemaDto(row) };
  }

  async createCinema(payload) {
    const created = await this.repo.createCinema(payload);
    return { data: toCinemaDto(created) };
  }

  async updateCinema(id, payload) {
    const existing = await this.repo.findCinemaById(id);
    if (!existing) throw notFound('Cụm rạp không tồn tại.');
    const updated = await this.repo.updateCinema(id, payload);
    return { data: toCinemaDto(updated) };
  }

  async deleteCinema(id) {
    const existing = await this.repo.findCinemaById(id);
    if (!existing) throw notFound('Cụm rạp không tồn tại.');
    if (await this.repo.countRooms(id) > 0) {
      throw conflict('Không thể xóa cụm rạp đang có phòng chiếu.');
    }
    try {
      await this.repo.deleteCinema(id);
    } catch (error) {
      if (error?.code === '23503') throw conflict('Không thể xóa cụm rạp đang được tham chiếu.');
      throw error;
    }
    return { message: 'Đã xóa cụm rạp thành công.' };
  }

  async listRooms(cinemaId) {
    const cinema = await this.repo.findCinemaById(cinemaId);
    if (!cinema) throw notFound('Cụm rạp không tồn tại.');
    const rows = await this.repo.findRoomsByCinema(cinemaId);
    return { data: rows.map(toRoomDto) };
  }

  async createRoom(cinemaId, payload) {
    const cinema = await this.repo.findCinemaById(cinemaId);
    if (!cinema) throw notFound('Cụm rạp không tồn tại.');
    try {
      const created = await this.repo.createRoom({ cinema_id: cinemaId, ...payload });
      return { data: toRoomDto(created) };
    } catch (error) {
      if (error?.code === '23505') throw conflict('Tên phòng đã tồn tại trong cụm rạp này.');
      throw error;
    }
  }

  async updateRoom(id, payload) {
    const existing = await this.repo.findRoomById(id);
    if (!existing) throw notFound('Phòng chiếu không tồn tại.');
    try {
      const updated = await this.repo.updateRoom(id, payload);
      return { data: toRoomDto(updated) };
    } catch (error) {
      if (error?.code === '23505') throw conflict('Tên phòng đã tồn tại trong cụm rạp này.');
      throw error;
    }
  }

  async deleteRoom(id) {
    const existing = await this.repo.findRoomById(id);
    if (!existing) throw notFound('Phòng chiếu không tồn tại.');
    if (await this.repo.hasShowtimes(id)) {
      throw conflict('Không thể xóa phòng đang có lịch chiếu.');
    }
    try {
      await this.repo.deleteRoomWithSeats(id);
    } catch (error) {
      if (error?.code === '23503') throw conflict('Không thể xóa phòng đang được tham chiếu.');
      throw error;
    }
    return { message: 'Đã xóa phòng chiếu thành công.' };
  }

  async listSeats(roomId) {
    const room = await this.repo.findRoomById(roomId);
    if (!room) throw notFound('Phòng chiếu không tồn tại.');
    const rows = await this.repo.findSeatsByRoom(roomId);
    return { data: rows.map(toSeatDto) };
  }

  async replaceSeats(roomId, seats) {
    const room = await this.repo.findRoomById(roomId);
    if (!room) throw notFound('Phòng chiếu không tồn tại.');
    if (await this.repo.hasShowtimes(roomId)) {
      throw conflict('Không thể thay đổi sơ đồ ghế của phòng đang có lịch chiếu.');
    }
    try {
      const rows = await this.repo.replaceSeats(roomId, seats);
      return { data: rows.map(toSeatDto) };
    } catch (error) {
      if (error?.code === '23503') throw conflict('Không thể thay đổi ghế đang được tham chiếu.');
      throw error;
    }
  }
}
