export class BookingRepository {
  constructor(db) {
    this.db = db;
  }

  async findShowtimeWithSeats(showtimeId, trx = null) {
    const db = trx || this.db;
    const showtime = await db('showtimes as sh')
      .join('rooms as r', 'r.id', 'sh.room_id')
      .where('sh.id', showtimeId)
      .first(
        'sh.id',
        'sh.status',
        'sh.room_id',
        'r.name as room_name',
      );

    if (!showtime) return null;

    await db('showtime_seats')
      .where({ showtime_id: showtimeId, status: 'held' })
      .where('hold_expires_at', '<=', db.fn.now())
      .update({
        status: 'available',
        hold_expires_at: null,
        held_by_booking_id: null,
      });

    const seats = await db('showtime_seats as ss')
      .join('seats as s', 's.id', 'ss.seat_id')
      .leftJoin('prices as p', function joinPrice() {
        this.on('p.showtime_id', '=', 'ss.showtime_id')
          .andOn('p.seat_type', '=', 's.seat_type');
      })
      .where('ss.showtime_id', showtimeId)
      .orderBy('s.row_label', 'asc')
      .orderBy('s.seat_number', 'asc')
      .select(
        's.id as seat_id',
        's.row_label',
        's.seat_number',
        's.seat_type',
        's.couple_pair_id',
        'ss.status',
        'p.amount_vnd',
      );

    return { showtime, seats };
  }

  async findShowtimeWithSeatsTransaction(showtimeId) {
    return this.db.transaction((trx) => this.findShowtimeWithSeats(showtimeId, trx));
  }
}
