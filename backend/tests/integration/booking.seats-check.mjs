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

test('C-03: seat availability API exposes real states without mutating expired holds', async (t) => {
  t.after(async () => db.destroy());

  t.after(async () => {
    try {
      const tag = randomUUID();
      const [cinema] = await trx('cinemas').insert({
        name: `C03 ${tag}`, address: 'Synthetic test',
      }).returning(['id']);
      const [room] = await trx('rooms').insert({
        cinema_id: cinema.id, name: `C03 room ${tag}`,
      }).returning(['id']);
      const [movie] = await trx('movies').insert({
        title: `C03 movie ${tag}`, duration_minutes: 100,
      }).returning(['id']);
      const [showtime] = await trx('showtimes').insert({
        movie_id: movie.id,
        room_id: room.id,
        starts_at: new Date(Date.now() + 86400000),
        ends_at: new Date(Date.now() + 90000000),
        status: 'on_sale',
      }).returning(['id']);
      const [booking] = await trx('bookings').insert({
        showtime_id: showtime.id,
        reference_code: `C03-${tag}`,
        status: 'pending',
      }).returning(['id']);

      const seats = [];
      for (const [number, seatType, status] of [
        [1, 'standard', 'available'],
        [2, 'vip', 'held'],
        [3, 'vip', 'sold'],
      ]) {
        const [seat] = await trx('seats').insert({
          room_id: room.id,
          row_label: 'A',
          seat_number: number,
          seat_type: seatType,
        }).returning(['id']);
        await trx('prices').insert({
          showtime_id: showtime.id,
          seat_type: seatType,
          amount_vnd: seatType === 'standard' ? 85000 : 120000,
        }).onConflict(['showtime_id', 'seat_type']).merge(['amount_vnd']);
        const holdExpiresAt = status === 'held'
          ? new Date(Date.now() - 60000)
          : null;
        const [showtimeSeat] = await trx('showtime_seats').insert({
          showtime_id: showtime.id,
          seat_id: seat.id,
          status,
          hold_expires_at: holdExpiresAt,
          held_by_booking_id: status === 'held' ? booking.id : null,
        }).returning(['id']);
        seats.push({ seat, showtimeSeat });
      }

      const app = createApp({ database: trx });
      const response = await request(app)
        .get(`/api/v1/showtimes/${showtime.id}/seats`);

      assert.equal(response.status, 200);
      assert.equal(response.body.data.length, 3);
      assert.deepEqual(
        response.body.data.map((seat) => [seat.rowLabel, seat.seatNumber, seat.status, seat.amountVnd]),
        [['A', 1, 'available', 85000], ['A', 2, 'available', 120000], ['A', 3, 'sold', 120000]],
      );
      assert.equal(Object.hasOwn(response.body.data[0], 'heldByBookingId'), false);
      assert.equal(Object.hasOwn(response.body.data[0], 'guestEmail'), false);

      const unavailable = await trx('showtime_seats')
        .where({ id: seats[1].showtimeSeat.id })
        .first(['status', 'hold_expires_at', 'held_by_booking_id']);
      assert.equal(unavailable.status, 'held');
      assert.ok(unavailable.hold_expires_at);
      assert.equal(unavailable.held_by_booking_id, booking.id);
      assert.equal((await trx('bookings').where({ id: booking.id }).first('status')).status, 'pending');

      const missing = await request(app)
        .get(`/api/v1/showtimes/${randomUUID()}/seats`);
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, 'RESOURCE_NOT_FOUND');

      const malformed = await request(app).get('/api/v1/showtimes/not-a-uuid/seats');
      assert.equal(malformed.status, 400);
      assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
    } finally {
      await db.destroy();
    }
  });

  const tag = randomUUID();
  const [cinema] = await db('cinemas').insert({
    name: `C03 ${tag}`, address: 'Synthetic test',
  }).returning(['id']);
  fixtures.cinemaId = cinema.id;

  const [room] = await db('rooms').insert({
    cinema_id: cinema.id, name: `C03 room ${tag}`,
  }).returning(['id']);
  fixtures.roomId = room.id;

  const [movie] = await db('movies').insert({
    title: `C03 movie ${tag}`, duration_minutes: 100,
  }).returning(['id']);
  fixtures.movieId = movie.id;

  const [showtime] = await db('showtimes').insert({
    movie_id: movie.id,
    room_id: room.id,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning(['id']);
  fixtures.showtimeId = showtime.id;

  const seats = [];
  for (const [number, seatType, status] of [
    [1, 'standard', 'available'],
    [2, 'vip', 'held'],
    [3, 'vip', 'sold'],
  ]) {
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'A',
      seat_number: number,
      seat_type: seatType,
    }).returning(['id']);
    fixtures.seatIds.push(seat.id);

    await db('prices').insert({
      showtime_id: showtime.id,
      seat_type: seatType,
      amount_vnd: seatType === 'standard' ? 85000 : 120000,
    }).onConflict(['showtime_id', 'seat_type']).merge(['amount_vnd']);

    const holdExpiresAt = status === 'held'
      ? new Date(Date.now() - 60000)
      : null;
    const [showtimeSeat] = await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status,
      hold_expires_at: holdExpiresAt,
    }).returning(['id']);
    seats.push({ seat, showtimeSeat });
  }

  const app = createApp({ database: db });
  const response = await request(app)
    .get(`/api/v1/showtimes/${showtime.id}/seats`);

  assert.equal(response.status, 200);
  assert.equal(response.body.data.length, 3);
  assert.deepEqual(
    response.body.data.map((seat) => [seat.seatLabel, seat.status, seat.amountVnd]),
    [['A1', 'available', 85000], ['A2', 'available', 120000], ['A3', 'sold', 120000]],
  );
  assert.equal(Object.hasOwn(response.body.data[0], 'heldByBookingId'), false);
  assert.equal(Object.hasOwn(response.body.data[0], 'guestEmail'), false);

  const unavailable = await db('showtime_seats')
    .where({ id: seats[1].showtimeSeat.id })
    .first(['status', 'hold_expires_at', 'held_by_booking_id']);
  assert.equal(unavailable.status, 'available');
  assert.equal(unavailable.hold_expires_at, null);
  assert.equal(unavailable.held_by_booking_id, null);

  const missing = await request(app)
    .get(`/api/v1/showtimes/${randomUUID()}/seats`);
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'SHOWTIME_NOT_FOUND');

  const malformed = await request(app).get('/api/v1/showtimes/not-a-uuid/seats');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
});
