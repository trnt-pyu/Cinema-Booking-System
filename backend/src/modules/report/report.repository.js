import { db as defaultDb } from '../../config/db.js';
import { requireVietnamDayBounds } from '../../utils/vietnam-time.js';

export class ReportRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async getRevenueData({ cinemaId, cinemaIds, movieId, fromDate, toDate } = {}) {
    const query = this.db('bookings')
      .join('showtimes', 'showtimes.id', 'bookings.showtime_id')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .where('bookings.status', 'confirmed')
      .select(
        'bookings.id as booking_id',
        'bookings.total_amount_vnd',
        'bookings.created_at as booking_created_at',
        'showtimes.id as showtime_id',
        'showtimes.starts_at as showtime_starts_at',
        'movies.id as movie_id',
        'movies.title as movie_title',
        'cinemas.id as cinema_id',
        'cinemas.name as cinema_name',
      );

    if (cinemaIds) query.whereIn('rooms.cinema_id', cinemaIds);
    else if (cinemaId) query.where('rooms.cinema_id', cinemaId);
    if (movieId) {
      query.where('showtimes.movie_id', movieId);
    }
    if (fromDate) {
      const fromBounds = requireVietnamDayBounds(fromDate, 'fromDate');
      query.where('bookings.created_at', '>=', fromBounds.startIso);
    }
    if (toDate) {
      const toBounds = requireVietnamDayBounds(toDate, 'toDate');
      query.where('bookings.created_at', '<', toBounds.nextStartIso);
    }

    const bookingRows = await query.orderBy('bookings.created_at', 'asc');
    const bookingIds = bookingRows.map((b) => b.booking_id);

    // Get ticket count per booking from booking_seats
    let seatCountsByBooking = {};
    if (bookingIds.length > 0) {
      const seatCounts = await this.db('booking_seats')
        .whereIn('booking_id', bookingIds)
        .groupBy('booking_id')
        .select('booking_id')
        .count({ count: '*' });

      for (const row of seatCounts) {
        seatCountsByBooking[row.booking_id] = Number(row.count || 0);
      }
    }

    return bookingRows.map((b) => ({
      ...b,
      total_amount_vnd: Number(b.total_amount_vnd || 0),
      tickets_sold: seatCountsByBooking[b.booking_id] ?? 0,
    }));
  }

  async getOccupancyData({ cinemaId, cinemaIds, movieId, fromDate, toDate } = {}) {
    const query = this.db('showtimes')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .select(
        'showtimes.id as showtime_id',
        'showtimes.starts_at',
        'showtimes.ends_at',
        'showtimes.status',
        'movies.archived_at as movie_archived_at',
        'movies.id as movie_id',
        'movies.title as movie_title',
        'rooms.id as room_id',
        'rooms.name as room_name',
        'cinemas.id as cinema_id',
        'cinemas.name as cinema_name',
      );

    if (cinemaIds) query.whereIn('cinemas.id', cinemaIds);
    else if (cinemaId) query.where('cinemas.id', cinemaId);
    if (movieId) {
      query.where('showtimes.movie_id', movieId);
    }
    if (fromDate) {
      const fromBounds = requireVietnamDayBounds(fromDate, 'fromDate');
      query.where('showtimes.starts_at', '>=', fromBounds.startIso);
    }
    if (toDate) {
      const toBounds = requireVietnamDayBounds(toDate, 'toDate');
      query.where('showtimes.starts_at', '<', toBounds.nextStartIso);
    }

    query.orderBy('showtimes.starts_at', 'asc');
    const showtimeRows = await query;
    const showtimeIds = showtimeRows.map((s) => s.showtime_id);

    let statsByShowtime = {};
    if (showtimeIds.length > 0) {
      const seatStats = await this.db('showtime_seats')
        .whereIn('showtime_id', showtimeIds)
        .groupBy('showtime_id')
        .select('showtime_id')
        .count({ total_seats: '*' })
        .count({
          booked_seats: this.db.raw("CASE WHEN status = 'sold' THEN 1 END"),
        });

      for (const stat of seatStats) {
        statsByShowtime[stat.showtime_id] = {
          total_seats: Number(stat.total_seats || 0),
          booked_seats: Number(stat.booked_seats || 0),
        };
      }
    }

    return showtimeRows.map((s) => {
      const stats = statsByShowtime[s.showtime_id] || { total_seats: 0, booked_seats: 0 };
      return {
        ...s,
        total_seats: stats.total_seats,
        booked_seats: stats.booked_seats,
      };
    });
  }
}
