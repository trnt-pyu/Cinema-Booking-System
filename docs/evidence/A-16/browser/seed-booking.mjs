import knex from 'knex';
import { createHash, randomUUID } from 'node:crypto';
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const customer = await db('users').where({ email: 'e2e.customer@example.test' }).first('id');
// N picks the cinema (0 = first by name) so several bookings can be seeded: a room name is unique per cinema.
const cinema = await db('cinemas').orderBy('name').offset(Number(process.env.N ?? 0)).first('id');
const [room] = await db('rooms').insert({ cinema_id: cinema.id, name: 'Phòng E2E' }).returning(['id']);
const [seat] = await db('seats').insert({ room_id: room.id, row_label: 'A', seat_number: 1, seat_type: 'standard' }).returning(['id']);
const [movie] = await db('movies').insert({ title: 'Phim E2E tổng hợp', duration_minutes: 100 }).returning(['id']);
const [showtime] = await db('showtimes').insert({ movie_id: movie.id, room_id: room.id, starts_at: new Date(Date.now() + 3 * 86400000), ends_at: new Date(Date.now() + 3 * 86400000 + 6000000), status: 'on_sale' }).returning(['id']);
const [ss] = await db('showtime_seats').insert({ showtime_id: showtime.id, seat_id: seat.id, status: 'sold', hold_expires_at: null }).returning(['id']);
const [booking] = await db('bookings').insert({ user_id: customer.id, showtime_id: showtime.id, reference_code: 'E2E-' + randomUUID().slice(0, 8).toUpperCase(), status: 'confirmed', total_amount_vnd: 90000 }).returning(['id', 'reference_code']);
const [bookingSeat] = await db('booking_seats').insert({ booking_id: booking.id, showtime_seat_id: ss.id, unit_price_vnd: 90000 }).returning(['id']);
// A confirmed booking has a valid ticket; without it cancellation answers 409 BOOKING_NOT_CANCELLABLE.
await db('tickets').insert({ booking_id: booking.id, booking_seat_id: bookingSeat.id, qr_token_hash: createHash('sha256').update(randomUUID()).digest('hex'), status: 'valid' });
const [payment] = await db('payments').insert({ booking_id: booking.id, amount_vnd: 90000, status: 'succeeded', idempotency_key: randomUUID(), provider_reference: 'E2E-' + randomUUID(), paid_at: new Date() }).returning(['id']);
await db('payment_confirmation_outbox').insert({ payment_id: payment.id, event_id: randomUUID(), payload: { bookingId: booking.id, paymentId: payment.id }, status: 'completed' });
console.log(JSON.stringify(booking));
await db.destroy();
