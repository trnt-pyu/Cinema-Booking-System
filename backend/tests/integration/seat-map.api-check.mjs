import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('C-03 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
const rollbackSentinel = new Error('C03_ROLLBACK');

async function insertId(trx, table, data) {
  const [row] = await trx(table).insert(data).returning('id');
  return row.id;
}

test('C-03: public seat-map API scopes seats and computes active, expired, and sold status', async (t) => {
  t.after(async () => db.destroy());
  let passed = false;
  try {
    await db.transaction(async (trx) => {
      const cinemaId = await insertId(trx, 'cinemas', { name: `C03 ${randomUUID()}`, address: 'Test' });
      const roomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'C03 Room' });
      const otherRoomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'C03 Other Room' });
      const movieId = await insertId(trx, 'movies', { title: 'C03 Movie', duration_minutes: 100 });
      const showtimeId = await insertId(trx, 'showtimes', {
        movie_id: movieId,
        room_id: roomId,
        starts_at: '2030-07-20T10:00:00Z',
        ends_at: '2030-07-20T11:40:00Z',
        status: 'on_sale',
      });
      const customer = await insertId(trx, 'users', {
        email: `${randomUUID()}@example.invalid`,
        password_hash: 'test-only',
      });
      const bookingId = await insertId(trx, 'bookings', {
        user_id: customer,
        showtime_id: showtimeId,
        reference_code: `C03-${randomUUID()}`,
        guest_email: 'private@example.invalid',
        guest_full_name: 'Private Customer',
      });

      const activeHeldSeatId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'A', seat_number: 1, seat_type: 'standard',
      });
      const expiredHeldSeatId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'A', seat_number: 2, seat_type: 'vip',
      });
      const soldSeatId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'A', seat_number: 3, seat_type: 'couple',
      });
      const availableSeatId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'A', seat_number: 4, seat_type: 'standard',
      });
      const otherRoomSeatId = await insertId(trx, 'seats', {
        room_id: otherRoomId, row_label: 'Z', seat_number: 1, seat_type: 'standard',
      });

      await trx('prices').insert([
        { showtime_id: showtimeId, seat_type: 'standard', amount_vnd: 85000 },
        { showtime_id: showtimeId, seat_type: 'vip', amount_vnd: 110000 },
      ]);
      await trx('showtime_seats').insert([
        {
          showtime_id: showtimeId,
          seat_id: activeHeldSeatId,
          status: 'held',
          held_by_booking_id: bookingId,
          hold_expires_at: new Date(Date.now() + 60_000),
        },
        {
          showtime_id: showtimeId,
          seat_id: expiredHeldSeatId,
          status: 'held',
          held_by_booking_id: bookingId,
          hold_expires_at: new Date(Date.now() - 60_000),
        },
        { showtime_id: showtimeId, seat_id: soldSeatId, status: 'sold' },
        { showtime_id: showtimeId, seat_id: otherRoomSeatId, status: 'available' },
      ]);

      const app = createApp({ database: trx });
      const response = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.data.map((seat) => seat.seatId), [
        activeHeldSeatId,
        expiredHeldSeatId,
        soldSeatId,
        availableSeatId,
      ]);
      assert.deepEqual(response.body.data.map((seat) => seat.status), [
        'held',
        'available',
        'sold',
        'available',
      ]);
      assert.deepEqual(response.body.data.map((seat) => seat.amountVnd), [
        85000,
        110000,
        null,
        85000,
      ]);
      assert.equal(
        JSON.stringify(response.body).includes('private@example.invalid'),
        false,
        'Seat map must not expose customer data',
      );
      assert.equal(JSON.stringify(response.body).includes('Private Customer'), false);

      const missing = await request(app).get(`/api/v1/showtimes/${randomUUID()}/seats`);
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, 'RESOURCE_NOT_FOUND');
      passed = true;
      throw rollbackSentinel;
    });
  } catch (error) {
    if (error !== rollbackSentinel) throw error;
  }
  assert.equal(passed, true);
});
