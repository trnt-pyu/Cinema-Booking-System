import { excludeFoundation } from '../cinema/discovery.js';
import { db as defaultDb } from '../../config/db.js';

export class SeatMapRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  async findByShowtimeId(showtimeId) {
    const rows = await this.db('showtimes')
      .join('movies', 'movies.id', 'showtimes.movie_id')
      .whereNull('movies.archived_at')
      .join('rooms', 'rooms.id', 'showtimes.room_id')
      .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
      .leftJoin('seats', function joinRoomSeats() {
        this.on('seats.room_id', '=', 'showtimes.room_id');
      })
      .leftJoin('showtime_seats', function joinShowtimeSeat() {
        this.on('showtime_seats.showtime_id', '=', 'showtimes.id')
          .andOn('showtime_seats.seat_id', '=', 'seats.id');
      })
      .leftJoin('seats as partner', function joinPartner() {
        this.on('partner.id', '=', 'seats.couple_pair_id')
          .andOn('partner.room_id', '=', 'showtimes.room_id');
      })
      .leftJoin('prices', function joinSeatPrice() {
        this.on('prices.showtime_id', '=', 'showtimes.id')
          .andOn('prices.seat_type', '=', 'seats.seat_type');
      })
      .select(
        'movies.title as movie_title',
        'movies.poster_url',
        'cinemas.name as cinema_name',
        'rooms.name as room_name',
        'showtimes.starts_at',
        'seats.id as seat_id',
        'seats.row_label',
        'seats.seat_number',
        'seats.seat_type',
        'partner.id as couple_pair_id',
        'partner.seat_type as couple_pair_seat_type',
        'partner.couple_pair_id as couple_pair_back_link',
        'showtime_seats.id as showtime_seat_id',
        'prices.amount_vnd',
        this.db.raw(`
          CASE
            WHEN showtime_seats.status = 'sold' THEN 'sold'
            WHEN showtime_seats.status = 'held'
              AND showtime_seats.hold_expires_at > clock_timestamp() THEN 'held'
            ELSE 'available'
          END AS seat_status
        `),
      )
      .modify(excludeFoundation)
      .where('showtimes.id', showtimeId)
      .where('showtimes.status', 'on_sale')
      .where('showtimes.starts_at', '>', this.db.raw('clock_timestamp()'))
      .orderBy('seats.row_label')
      .orderBy('seats.seat_number');

    if (rows.length === 0) return null;
    if (rows.some((row) => row.seat_id && !row.showtime_seat_id)) {
      throw new Error(`Seat map data incomplete for showtime ${showtimeId}`);
    }

    const [session] = rows;
    return {
      screening: {
        id: showtimeId,
        title: session.movie_title,
        posterUrl: session.poster_url,
        cinemaName: session.cinema_name,
        roomName: session.room_name,
        startsAt: new Date(session.starts_at).toISOString(),
      },
      seats: rows
        .filter((row) => row.seat_id)
        .map((row) => ({
          seatId: row.seat_id,
          rowLabel: row.row_label,
          seatNumber: Number(row.seat_number),
          seatType: row.seat_type,
          status: row.seat_status,
          amountVnd: row.amount_vnd === null ? null : Number(row.amount_vnd),
          couplePairId: row.seat_type === 'couple'
            && row.couple_pair_seat_type === 'couple'
            && row.couple_pair_back_link === row.seat_id
            ? row.couple_pair_id
            : null,
        })),
    };
  }
}
