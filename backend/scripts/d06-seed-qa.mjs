/** Create one isolated QA booking. Never execute against cinema_dev or production. */
import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { issueTicketsForConfirmedBooking } from '../src/modules/ticket/ticket.service.js';

const connection = process.env.DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_d06_qa') {
  throw new Error('Refusing to seed outside isolated cinema_d06_qa');
}
const db = knex({ client: 'pg', connection });
async function insertId(trx, table, values) {
  const [row] = await trx(table).insert(values).returning('id');
  return row.id;
}
try {
  const result = await db.transaction(async trx => {
    const cinemaId = await insertId(trx, 'cinemas', { name: 'Cinema D06 QA', address: 'Sandbox only' });
    const roomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'Room D06' });
    const seatId = await insertId(trx, 'seats', { room_id: roomId, row_label: 'A', seat_number: 1 });
    const movieId = await insertId(trx, 'movies', { title: 'D06 Demo Film', duration_minutes: 100 });
    const showtimeId = await insertId(trx, 'showtimes', {
      movie_id: movieId, room_id: roomId,
      starts_at: '2030-07-20T10:00:00Z', ends_at: '2030-07-20T11:40:00Z',
    });
    const showtimeSeatId = await insertId(trx, 'showtime_seats', {
      showtime_id: showtimeId, seat_id: seatId, status: 'sold',
    });
    const referenceCode = `BK-D06-${randomUUID()}`;
    const bookingId = await insertId(trx, 'bookings', {
      showtime_id: showtimeId, reference_code: referenceCode,
      guest_email: 'guest-d06@example.test', status: 'confirmed', total_amount_vnd: 85000,
    });
    await insertId(trx, 'booking_seats', {
      booking_id: bookingId, showtime_seat_id: showtimeSeatId, unit_price_vnd: 85000,
    });
    // Returned raw QR is intentionally not logged. It can be rotated on verified lookup.
    await issueTicketsForConfirmedBooking(trx, bookingId);
    return { referenceCode, email: 'guest-d06@example.test' };
  });
  console.log('D06 QA fixture created:', JSON.stringify(result));
} finally {
  await db.destroy();
}
