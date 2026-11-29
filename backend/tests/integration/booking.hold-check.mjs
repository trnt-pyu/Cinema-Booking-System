import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const app = createApp({ database: db });
const originalBookingSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
process.env.BOOKING_ACCESS_TOKEN_SECRET = 'c04-integration-secret';

async function fixture(seatCount = 3) {
  const tag = randomUUID();
  const [cinema] = await db('cinemas').insert({
    name: `C04 ${tag}`, address: 'Synthetic C04 test',
  }).returning(['id']);
  const [room] = await db('rooms').insert({
    cinema_id: cinema.id, name: `C04 room ${tag}`,
  }).returning(['id']);
  const [movie] = await db('movies').insert({
    title: `C04 movie ${tag}`, duration_minutes: 100,
  }).returning(['id']);
  const [showtime] = await db('showtimes').insert({
    movie_id: movie.id,
    room_id: room.id,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning(['id']);
  const seats = [];
  for (let seatNumber = 1; seatNumber <= seatCount; seatNumber += 1) {
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'A',
      seat_number: seatNumber,
      seat_type: 'standard',
    }).returning(['id']);
    await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status: 'available',
    });
    seats.push(seat.id);
  }
  await db('prices').insert({
    showtime_id: showtime.id,
    seat_type: 'standard',
    amount_vnd: 85000,
  });
  return { cinema, room, movie, showtime, seats };
}

async function cleanup(data) {
  if (!data) return;
  const bookingIds = db('bookings')
    .where({ showtime_id: data.showtime.id })
    .select('id');
  await db('booking_items').whereIn('booking_id', bookingIds).del();
  await db('booking_seats').whereIn('booking_id', bookingIds).del();
  await db('bookings').where({ showtime_id: data.showtime.id }).del();
  await db('showtime_seats').where({ showtime_id: data.showtime.id }).del();
  await db('prices').where({ showtime_id: data.showtime.id }).del();
  await db('showtimes').where({ id: data.showtime.id }).del();
  await db('seats').where({ room_id: data.room.id }).del();
  await db('movies').where({ id: data.movie.id }).del();
  await db('rooms').where({ id: data.room.id }).del();
  await db('cinemas').where({ id: data.cinema.id }).del();
}

function hold(showtime, seats, key = randomUUID(), guestEmail = 'c04@example.invalid') {
  return request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', key)
    .send({
      showtimeId: showtime.id,
      seatIds: seats,
      guestInfo: {
        fullName: 'C04 Integration Guest',
        email: guestEmail,
        phone: '0901234567',
      },
    });
}

test('C-04: atomic seat hold concurrency and lifecycle on PostgreSQL', async (t) => {
  t.after(async () => {
    if (originalBookingSecret === undefined) delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
    else process.env.BOOKING_ACCESS_TOKEN_SECRET = originalBookingSecret;
    await db.destroy();
  });

  await t.test('only one of two concurrent requests can hold the same seat', async () => {
    const data = await fixture(2);
    try {
      const responses = await Promise.all([
        hold(data.showtime, [data.seats[0]], randomUUID(), 'first@example.invalid'),
        hold(data.showtime, [data.seats[0]], randomUUID(), 'second@example.invalid'),
      ]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
      assert.equal(responses.filter((response) => response.status === 201).length, 1);
      const held = await db('showtime_seats')
        .where({ seat_id: data.seats[0], status: 'held' })
        .count('* as count')
        .first();
      assert.equal(Number(held.count), 1);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('multi-seat hold is all-or-nothing when one seat is sold', async () => {
    const data = await fixture(2);
    try {
      await db('showtime_seats')
        .where({ showtime_id: data.showtime.id, seat_id: data.seats[1] })
        .update({ status: 'sold' });
      const response = await hold(data.showtime, data.seats);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'SEAT_ALREADY_HELD');
      const bookings = await db('bookings')
        .where({ showtime_id: data.showtime.id })
        .count('* as count')
        .first();
      assert.equal(Number(bookings.count), 0);
      assert.equal(
        (await db('showtime_seats')
          .where({ showtime_id: data.showtime.id, seat_id: data.seats[0] })
          .first()).status,
        'available',
      );
    } finally {
      await cleanup(data);
    }
  });

  await t.test('expired holds are released and rebooking succeeds', async () => {
    const data = await fixture(1);
    try {
      const first = await hold(data.showtime, data.seats);
      assert.equal(first.status, 201);
      await db('showtime_seats')
        .where({ showtime_id: data.showtime.id })
        .update({ hold_expires_at: new Date(Date.now() - 1000) });

      const availability = await request(app)
        .get(`/api/v1/showtimes/${data.showtime.id}/seats`);
      assert.equal(availability.status, 200);
      assert.equal(availability.body.data[0].status, 'available');
      const expired = await db('bookings')
        .where({ id: first.body.data.bookingId })
        .first();
      assert.equal(expired.status, 'expired');

      const second = await hold(data.showtime, data.seats);
      assert.equal(second.status, 201);
      assert.notEqual(second.body.data.bookingId, first.body.data.bookingId);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('only the guest capability owner can cancel a hold', async () => {
    const data = await fixture(1);
    try {
      const created = await hold(data.showtime, data.seats);
      const bookingId = created.body.data.bookingId;
      const forbidden = await request(app)
        .delete(`/api/v1/bookings/${bookingId}/hold`);
      assert.equal(forbidden.status, 403);

      const released = await request(app)
        .delete(`/api/v1/bookings/${bookingId}/hold`)
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(released.status, 200);
      assert.equal(released.body.data.status, 'cancelled');
      assert.equal(
        (await db('showtime_seats').where({ showtime_id: data.showtime.id }).first()).status,
        'available',
      );
    } finally {
      await cleanup(data);
    }
  });

  await t.test('duplicate requests replay and conflicting requests reject', async () => {
    const data = await fixture(1);
    try {
      const key = randomUUID();
      const first = await hold(data.showtime, data.seats, key);
      const replay = await hold(data.showtime, [...data.seats].reverse(), key);
      assert.equal(first.status, 201);
      assert.equal(replay.status, 201);
      assert.equal(replay.body.data.bookingId, first.body.data.bookingId);

      const conflict = await hold(
        data.showtime,
        data.seats,
        key,
        'different@example.invalid',
      );
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('validation failure rolls back the entire transaction', async () => {
    const data = await fixture(2);
    try {
      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos: [{ productId: randomUUID(), quantity: 1 }],
          guestInfo: {
            fullName: 'Rollback Guest',
            email: 'rollback@example.invalid',
            phone: '0901234567',
          },
        });
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'PRODUCT_NOT_FOUND');
      const bookings = await db('bookings')
        .where({ showtime_id: data.showtime.id })
        .count('* as count')
        .first();
      assert.equal(Number(bookings.count), 0);
      const available = await db('showtime_seats')
        .where({ showtime_id: data.showtime.id, status: 'available' })
        .count('* as count')
        .first();
      assert.equal(Number(available.count), 2);
    } finally {
      await cleanup(data);
    }
  });
});
