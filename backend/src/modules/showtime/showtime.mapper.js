export function formatIsoDate(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return String(val);
}

export function toPriceDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    showtimeId: row.showtime_id,
    seatType: row.seat_type,
    amountVnd: Number(row.amount_vnd),
    createdAt: formatIsoDate(row.created_at),
    updatedAt: formatIsoDate(row.updated_at),
  };
}

export function toShowtimeDto(row, prices = []) {
  if (!row) return null;

  return {
    id: row.id,
    movieId: row.movie_id,
    movieTitle: row.movie_title || row.title || null,
    cinemaId: row.cinema_id || null,
    cinemaName: row.cinema_name || null,
    roomId: row.room_id,
    roomName: row.room_name || null,
    startsAt: formatIsoDate(row.starts_at),
    endsAt: formatIsoDate(row.ends_at),
    cleaningBufferMinutes: Number(row.cleaning_buffer_minutes ?? 15),
    status: row.status || 'draft',
    prices: (prices || []).map(toPriceDto),
    createdAt: formatIsoDate(row.created_at),
    updatedAt: formatIsoDate(row.updated_at),
  };
}
