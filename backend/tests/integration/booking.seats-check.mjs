import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to a dedicated cinema_test database');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside database cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });

test('C-03: seat availability is read-only and hides expired hold ownership', async (t) => {
  const fixture = {
    cinemaId: null,
    roomId: null,
    movieId: null,
    showtimeId: null,
    bookingId: null,
    seatIds: [],
  };
  t.after(async () => {
    try {
      if (fixture.bookingId) await db('bookings').where({ id: fixture.bookingId }).del();
      if (fixture.showtimeId) {
        await db('showtime_seats').where({ showtime_id: fixture.showtimeId }).del();
        await db('prices').where({ showtime_id: fixture.showtimeId }).del();
        await db('showtimes').where({ id: fixture.showtimeId }).del();
      }
      if (fixture.seatIds.length) await db('seats').whereIn('id', fixture.seatIds).del();
      if (fixture.movieId) await db('movies').where({ id: fixture.movieId }).del();
      if (fixture.roomId) await db('rooms').where({ id: fixture.roomId }).del();
      if (fixture.cinemaId) await db('cinemas').where({ id: fixture.cinemaId }).del();
    } finally {
      await db.destroy();
    }
  });

  const tag = randomUUID();
  [fixture.cinemaId] = await db('cinemas')
    .insert({ name: `C03 ${tag}`, address: 'Synthetic test' })
    .returning('id').then((rows) => rows.map((row) => row.id));
  [fixture.roomId] = await db('rooms')
    .insert({ cinema_id: fixture.cinemaId, name: `C03 room ${tag}` })
    .returning('id').then((rows) => rows.map((row) => row.id));
  [fixture.movieId] = await db('movies')
    .insert({ title: `C03 movie ${tag}`, duration_minutes: 100 })
    .returning('id').then((rows) => rows.map((row) => row.id));
  [fixture.showtimeId] = await db('showtimes').insert({
    movie_id: fixture.movieId,
    room_id: fixture.roomId,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning('id').then((rows) => rows.map((row) => row.id));
  [fixture.bookingId] = await db('bookings').insert({
    showtime_id: fixture.showtimeId,
    reference_code: `C03-${tag}`,
    status: 'pending',
  }).returning('id').then((rows) => rows.map((row) => row.id));

  let expiredShowtimeSeatId;
  for (const [number, seatType, status] of [
    [1, 'standard', 'available'],
    [2, 'vip', 'held'],
    [3, 'vip', 'sold'],
  ]) {
    const [seat] = await db('seats').insert({
      room_id: fixture.roomId,
      row_label: 'A',
      seat_number: number,
      seat_type: seatType,
    }).returning('id');
    fixture.seatIds.push(seat.id);
    await db('prices').insert({
      showtime_id: fixture.showtimeId,
      seat_type: seatType,
      amount_vnd: seatType === 'standard' ? 85000 : 120000,
    }).onConflict(['showtime_id', 'seat_type']).merge(['amount_vnd']);
    const [showtimeSeat] = await db('showtime_seats').insert({
      showtime_id: fixture.showtimeId,
      seat_id: seat.id,
      status,
      hold_expires_at: status === 'held' ? new Date(Date.now() - 60000) : null,
      held_by_booking_id: status === 'held' ? fixture.bookingId : null,
    }).returning('id');
    if (status === 'held') expiredShowtimeSeatId = showtimeSeat.id;
  }

  const app = createApp({ database: db });
  const response = await request(app)
    .get(`/api/v1/showtimes/${fixture.showtimeId}/seats`);
  assert.equal(response.status, 200);
  assert.deepEqual(
    response.body.data.map((seat) => [
      seat.rowLabel,
      seat.seatNumber,
      seat.status,
      seat.amountVnd,
    ]),
    [['A', 1, 'available', 85000], ['A', 2, 'available', 120000], ['A', 3, 'sold', 120000]],
  );
  assert.equal(Object.hasOwn(response.body.data[0], 'heldByBookingId'), false);
  assert.equal(Object.hasOwn(response.body.data[0], 'guestEmail'), false);
  assert.equal(response.headers['cache-control'], 'no-store');

  const expiredSeat = await db('showtime_seats')
    .where({ id: expiredShowtimeSeatId })
    .first(['status', 'hold_expires_at', 'held_by_booking_id']);
  assert.equal(expiredSeat.status, 'held');
  assert.ok(expiredSeat.hold_expires_at);
  assert.equal(expiredSeat.held_by_booking_id, fixture.bookingId);
  assert.equal(
    (await db('bookings').where({ id: fixture.bookingId }).first('status')).status,
    'pending',
  );

  const missing = await request(app)
    .get(`/api/v1/showtimes/${randomUUID()}/seats`);
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'RESOURCE_NOT_FOUND');

  const malformed = await request(app).get('/api/v1/showtimes/not-a-uuid/seats');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
});
