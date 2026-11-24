// Shared isolated fixture factory. No production paths, no secrets in evidence.
import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import { issueTicketsForConfirmedBooking } from '../src/modules/ticket/ticket.service.js';
export function assertDatabase(connection, allowed) {
  if (!connection || !allowed.includes(new URL(connection).pathname)) throw new Error('D07 fixture requires an isolated QA/test database');
}
async function insertId(trx, table, values) { return (await trx(table).insert(values).returning('id'))[0].id; }
export async function makeFixtures(db) {
  const tag = randomUUID();
  const password = `D07!${randomBytes(12).toString('hex')}`;
  const salt = randomBytes(16).toString('hex');
  const password_hash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  // Both pre-C01 and post-C01 schemas are supported; no change to shared seat state.
  const seatStatus = await db.schema.hasColumn('showtime_seats', 'held_by_booking_id') ? 'sold' : 'booked';
  return db.transaction(async trx => {
    const f = { cinemas: [], rooms: [], showtimes: [], bookings: [], users: [], password, tag };
    f.movieId = await insertId(trx, 'movies', { title: `D07 QA ${tag.slice(0,8)}`, duration_minutes: 100 });
    for (const suffix of ['A', 'B']) {
      const cinemaId = await insertId(trx, 'cinemas', { name: `D07 QA ${suffix} ${tag.slice(0,8)}`, address: 'Synthetic QA only' });
      f.cinemas.push(cinemaId);
      const roomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: `D07 Room ${suffix}` }); f.rooms.push(roomId);
      const showtimeId = await insertId(trx, 'showtimes', { movie_id: f.movieId, room_id: roomId, starts_at: new Date(Date.now()+3600000), ends_at: new Date(Date.now()+9600000), status: 'on_sale' });
      f.showtimes.push(showtimeId);
      const bookingId = await insertId(trx, 'bookings', { showtime_id: showtimeId, reference_code: `BK-D07-${suffix}-${tag}`, guest_email: 'd07-guest@example.test', status: 'confirmed', total_amount_vnd: 85000 * (suffix === 'A' ? 5 : 1) }); f.bookings.push(bookingId);
      for (let n=1; n<=(suffix === 'A' ? 5 : 1); n++) {
        const seatId = await insertId(trx, 'seats', { room_id: roomId, row_label: 'A', seat_number: n });
        const showtimeSeatId = await insertId(trx, 'showtime_seats', { showtime_id: showtimeId, seat_id: seatId, status: seatStatus });
        await insertId(trx, 'booking_seats', { booking_id: bookingId, showtime_seat_id: showtimeSeatId, unit_price_vnd: 85000 });
      }
      const issued = await issueTicketsForConfirmedBooking(trx, bookingId);
      // Issuance is ordered by UUID, not seat number. Order fixtures by actual seat.
      const rows = await trx('tickets as t').join('booking_seats as bs','bs.id','t.booking_seat_id').join('showtime_seats as ss','ss.id','bs.showtime_seat_id').join('seats as s','s.id','ss.seat_id').where('t.booking_id',bookingId).orderBy('s.seat_number').select('t.id');
      const sorted = rows.map(row => issued.tickets.find(t => t.ticketId === row.id));
      if (suffix === 'A') f.ticketsA = sorted; else f.ticketsB = sorted;
    }
    await trx('tickets').where({ id: f.ticketsA[2].ticketId }).update({ status: 'cancelled' });
    for (const [name, role, cinema] of [['staffA','staff',f.cinemas[0]],['staffB','staff',f.cinemas[1]],['manager','manager',f.cinemas[0]],['unassigned','staff',null],['customer','customer',null]]) {
      const email = `d07-${name.toLowerCase()}-${tag.slice(0,8)}@example.test`;
      const userId = await insertId(trx, 'users', { email, password_hash, role, email_verified: true });
      const user = { userId, email, role, cinemaId: cinema }; f.users.push(user); f[name] = user;
      if (cinema) await insertId(trx, 'staff_assignments', { user_id: userId, cinema_id: cinema, role });
    }
    return f;
  });
}
export async function cleanupFixtures(db, f) {
  if (!f) return;
  await db.transaction(async trx => {
    const ids = await trx('tickets').whereIn('booking_id', f.bookings).pluck('id');
    await trx('ticket_checkins').whereIn('ticket_id', ids).del();
    await trx('tickets').whereIn('booking_id',f.bookings).del();
    await trx('booking_seats').whereIn('booking_id',f.bookings).del();
    await trx('bookings').whereIn('id',f.bookings).del();
    await trx('showtime_seats').whereIn('showtime_id',f.showtimes).del();
    await trx('showtimes').whereIn('id',f.showtimes).del();
    await trx('movies').where({id:f.movieId}).del();
    await trx('seats').whereIn('room_id',f.rooms).del();
    await trx('rooms').whereIn('id',f.rooms).del();
    await trx('staff_assignments').whereIn('user_id',f.users.map(u=>u.userId)).del();
    await trx('refresh_sessions').whereIn('user_id',f.users.map(u=>u.userId)).del();
    await trx('users').whereIn('id',f.users.map(u=>u.userId)).del();
    await trx('cinemas').whereIn('id',f.cinemas).del();
  });
}
