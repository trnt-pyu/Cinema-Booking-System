export class ReportService {
  constructor(repository) {
    this.repo = repository;
  }

  verifyScope(requestedCinemaId, userScope) {
    const forbidden = (message) => {
      const error = new Error(message);
      error.code = 'FORBIDDEN_CINEMA_SCOPE';
      error.status = 403;
      return error;
    };

    if (userScope?.role === 'admin') {
      return requestedCinemaId ? [requestedCinemaId] : undefined;
    }

    if (userScope?.role === 'manager') {
      const allowedCinemaIds = userScope.cinemaIds ?? (userScope.cinemaId ? [userScope.cinemaId] : []);
      if (!allowedCinemaIds.length) {
        throw forbidden('Tài khoản quản lý chưa được phân công cụm rạp.');
      }
      if (requestedCinemaId && !allowedCinemaIds.includes(requestedCinemaId)) {
        throw forbidden('Quản lý chỉ được phép truy cập dữ liệu của rạp được phân công.');
      }
      return requestedCinemaId ? [requestedCinemaId] : allowedCinemaIds;
    }

    // Thiếu thông tin xác thực hoặc vai trò khác: từ chối (không mặc định Admin).
    throw forbidden('Bạn không có quyền xem báo cáo.');
  }

  async getRevenueReport(filters, userScope) {
    const effectiveCinemaIds = this.verifyScope(filters.cinemaId, userScope);
    const rows = await this.repo.getRevenueData({
      ...filters,
      cinemaId: undefined,
      cinemaIds: effectiveCinemaIds,
    });

    let totalRevenueVnd = 0;
    let ticketsSold = 0;
    const confirmedBookings = rows.length;

    const movieMap = {};
    const cinemaMap = {};
    const dateMap = {};

    for (const r of rows) {
      totalRevenueVnd += r.total_amount_vnd;
      ticketsSold += r.tickets_sold;

      // Group by movie
      if (!movieMap[r.movie_id]) {
        movieMap[r.movie_id] = {
          movieId: r.movie_id,
          movieTitle: r.movie_title,
          totalRevenueVnd: 0,
          ticketsSold: 0,
          confirmedBookings: 0,
        };
      }
      movieMap[r.movie_id].totalRevenueVnd += r.total_amount_vnd;
      movieMap[r.movie_id].ticketsSold += r.tickets_sold;
      movieMap[r.movie_id].confirmedBookings += 1;

      // Group by cinema
      if (!cinemaMap[r.cinema_id]) {
        cinemaMap[r.cinema_id] = {
          cinemaId: r.cinema_id,
          cinemaName: r.cinema_name,
          totalRevenueVnd: 0,
          ticketsSold: 0,
          confirmedBookings: 0,
        };
      }
      cinemaMap[r.cinema_id].totalRevenueVnd += r.total_amount_vnd;
      cinemaMap[r.cinema_id].ticketsSold += r.tickets_sold;
      cinemaMap[r.cinema_id].confirmedBookings += 1;

      // Group by date
      let dateStr = 'unknown';
      if (r.booking_created_at) {
        if (r.booking_created_at instanceof Date) {
          dateStr = r.booking_created_at.toISOString().split('T')[0];
        } else if (typeof r.booking_created_at === 'string') {
          dateStr = r.booking_created_at.split('T')[0];
        }
      }

      if (!dateMap[dateStr]) {
        dateMap[dateStr] = {
          date: dateStr,
          totalRevenueVnd: 0,
          ticketsSold: 0,
          confirmedBookings: 0,
        };
      }
      dateMap[dateStr].totalRevenueVnd += r.total_amount_vnd;
      dateMap[dateStr].ticketsSold += r.tickets_sold;
      dateMap[dateStr].confirmedBookings += 1;
    }

    return {
      data: {
        summary: {
          totalRevenueVnd,
          ticketsSold,
          confirmedBookings,
        },
        byMovie: Object.values(movieMap),
        byCinema: Object.values(cinemaMap),
        byDate: Object.values(dateMap),
      },
    };
  }

  async getOccupancyReport(filters, userScope) {
    const effectiveCinemaIds = this.verifyScope(filters.cinemaId, userScope);
    const rows = await this.repo.getOccupancyData({
      ...filters,
      cinemaId: undefined,
      cinemaIds: effectiveCinemaIds,
    });

    let totalSeats = 0;
    let bookedSeats = 0;

    const cinemaMap = {};
    const movieMap = {};

    const byShowtime = rows.map((r) => {
      const showtimeTotal = Number(r.total_seats || 0);
      const showtimeBooked = Number(r.booked_seats || 0);
      const occupancyRatePercent = showtimeTotal > 0
        ? Number(((showtimeBooked / showtimeTotal) * 100).toFixed(2))
        : 0;

      totalSeats += showtimeTotal;
      bookedSeats += showtimeBooked;

      // Group by cinema
      if (!cinemaMap[r.cinema_id]) {
        cinemaMap[r.cinema_id] = {
          cinemaId: r.cinema_id,
          cinemaName: r.cinema_name,
          totalSeats: 0,
          bookedSeats: 0,
        };
      }
      cinemaMap[r.cinema_id].totalSeats += showtimeTotal;
      cinemaMap[r.cinema_id].bookedSeats += showtimeBooked;

      // Group by movie
      if (!movieMap[r.movie_id]) {
        movieMap[r.movie_id] = {
          movieId: r.movie_id,
          movieTitle: r.movie_title,
          totalSeats: 0,
          bookedSeats: 0,
        };
      }
      movieMap[r.movie_id].totalSeats += showtimeTotal;
      movieMap[r.movie_id].bookedSeats += showtimeBooked;

      let startsAtStr = r.starts_at;
      if (r.starts_at instanceof Date) startsAtStr = r.starts_at.toISOString();

      return {
        showtimeId: r.showtime_id,
        movieTitle: r.movie_title,
        cinemaName: r.cinema_name,
        roomName: r.room_name,
        startsAt: startsAtStr,
        totalSeats: showtimeTotal,
        bookedSeats: showtimeBooked,
        occupancyRatePercent,
      };
    });

    const summaryOccupancyRate = totalSeats > 0
      ? Number(((bookedSeats / totalSeats) * 100).toFixed(2))
      : 0;

    const byCinema = Object.values(cinemaMap).map((c) => ({
      ...c,
      occupancyRatePercent: c.totalSeats > 0
        ? Number(((c.bookedSeats / c.totalSeats) * 100).toFixed(2))
        : 0,
    }));

    const byMovie = Object.values(movieMap).map((m) => ({
      ...m,
      occupancyRatePercent: m.totalSeats > 0
        ? Number(((m.bookedSeats / m.totalSeats) * 100).toFixed(2))
        : 0,
    }));

    return {
      data: {
        summary: {
          totalSeats,
          bookedSeats,
          occupancyRatePercent: summaryOccupancyRate,
        },
        byShowtime,
        byCinema,
        byMovie,
      },
    };
  }
}
