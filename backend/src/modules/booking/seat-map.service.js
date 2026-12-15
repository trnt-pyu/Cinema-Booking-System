export class SeatMapService {
  constructor(repository) {
    this.repo = repository;
  }

  async getByShowtimeId(showtimeId) {
    const seatMap = await this.repo.findByShowtimeId(showtimeId);
    if (!seatMap) {
      const error = new Error('Suất chiếu không tồn tại.');
      error.code = 'RESOURCE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    return {
      data: seatMap.seats,
      ...(seatMap.seats.length && seatMap.screening ? { screening: seatMap.screening } : {}),
    };
  }
}
