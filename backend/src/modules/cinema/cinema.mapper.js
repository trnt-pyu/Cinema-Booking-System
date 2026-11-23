export function toCinemaDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    address: row.address || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export function toRoomDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    cinemaId: row.cinema_id,
    name: row.name,
  };
}

export function toSeatDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    rowLabel: row.row_label,
    seatNumber: Number(row.seat_number),
    seatType: row.seat_type,
  };
}
