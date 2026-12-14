import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { SHOWTIME_STATUS_FLOW } from '../../src/modules/showtime/showtime.service.js';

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
        starts_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day'"),
        ends_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day 100 minutes'"),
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
      const boundarySeatId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'A', seat_number: 5, seat_type: 'standard',
      });
      const pairId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'B', seat_number: 1, seat_type: 'couple',
      });
      const partnerId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'C', seat_number: 3, seat_type: 'couple', couple_pair_id: pairId,
      });
      await trx('seats').where({ id: pairId }).update({ couple_pair_id: partnerId });
      const otherRoomSeatId = await insertId(trx, 'seats', {
        room_id: otherRoomId, row_label: 'Z', seat_number: 1, seat_type: 'couple',
      });
      await trx('seats').where({ id: soldSeatId }).update({ couple_pair_id: otherRoomSeatId });
      const oneWayPairId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'D', seat_number: 1, seat_type: 'couple',
      });
      const oneWayPartnerId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'D', seat_number: 2, seat_type: 'couple',
      });
      await trx('seats').where({ id: oneWayPairId }).update({ couple_pair_id: oneWayPartnerId });
      const wrongTypePairId = await insertId(trx, 'seats', {
        room_id: roomId, row_label: 'E', seat_number: 1, seat_type: 'couple',
        couple_pair_id: activeHeldSeatId,
      });
      await trx('seats').where({ id: activeHeldSeatId }).update({ couple_pair_id: wrongTypePairId });

      await trx('prices').insert([
        { showtime_id: showtimeId, seat_type: 'standard', amount_vnd: 85000 },
        { showtime_id: showtimeId, seat_type: 'couple', amount_vnd: 130000 },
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
        { showtime_id: showtimeId, seat_id: availableSeatId, status: 'available' },
        {
          showtime_id: showtimeId, seat_id: boundarySeatId, status: 'held',
          held_by_booking_id: bookingId, hold_expires_at: trx.fn.now(),
        },
        {
          showtime_id: showtimeId, seat_id: pairId, status: 'held',
          held_by_booking_id: bookingId, hold_expires_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 minute'"),
        },
        { showtime_id: showtimeId, seat_id: partnerId, status: 'available' },
        { showtime_id: showtimeId, seat_id: otherRoomSeatId, status: 'available' },
        { showtime_id: showtimeId, seat_id: oneWayPairId, status: 'available' },
        { showtime_id: showtimeId, seat_id: oneWayPartnerId, status: 'available' },
        { showtime_id: showtimeId, seat_id: wrongTypePairId, status: 'available' },
      ]);

      const app = createApp({ database: trx });
      const response = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body.screening).sort(), [
        'cinemaName', 'id', 'posterUrl', 'roomName', 'startsAt', 'title',
      ]);
      assert.equal(response.body.screening.id, showtimeId);
      assert.equal(response.body.screening.title, 'C03 Movie');
      assert.equal(response.body.screening.roomName, 'C03 Room');
      assert.ok(Number.isFinite(Date.parse(response.body.screening.startsAt)));
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.deepEqual(response.body.data.map((seat) => seat.seatId), [
        activeHeldSeatId,
        expiredHeldSeatId,
        soldSeatId,
        availableSeatId,
        boundarySeatId,
        pairId,
        partnerId,
        oneWayPairId,
        oneWayPartnerId,
        wrongTypePairId,
      ]);
      assert.deepEqual(response.body.data.map((seat) => seat.status), [
        'held',
        'available',
        'sold',
        'available',
        'available',
        'held',
        'available',
        'available',
        'available',
        'available',
      ]);
      assert.deepEqual(response.body.data.map((seat) => seat.amountVnd), [
        85000,
        null,
        130000,
        85000,
        85000,
        130000,
        130000,
        130000,
        130000,
        130000,
      ]);
      assert.equal(response.body.data.find((seat) => seat.seatId === pairId).couplePairId, partnerId);
      assert.equal(response.body.data.find((seat) => seat.seatId === partnerId).couplePairId, pairId);
      assert.equal(response.body.data.find((seat) => seat.seatId === soldSeatId).couplePairId, null);
      assert.equal(response.body.data.find((seat) => seat.seatId === oneWayPairId).couplePairId, null);
      assert.equal(response.body.data.find((seat) => seat.seatId === oneWayPartnerId).couplePairId, null);
      assert.equal(response.body.data.find((seat) => seat.seatId === wrongTypePairId).couplePairId, null);
      assert.equal(response.body.data.find((seat) => seat.seatId === activeHeldSeatId).couplePairId, null);
      assert.equal(response.body.data.some((seat) => seat.seatId === otherRoomSeatId), false);
      assert.equal(new Set(response.body.data.map((seat) => seat.seatId)).size, response.body.data.length);
      assert.equal(
        JSON.stringify(response.body).includes('private@example.invalid'),
        false,
        'Seat map must not expose customer data',
      );
      assert.equal(JSON.stringify(response.body).includes('Private Customer'), false);

      await trx('showtime_seats').where({ showtime_id: showtimeId, seat_id: boundarySeatId }).update({
        hold_expires_at: trx.raw("clock_timestamp() + INTERVAL '200 milliseconds'"),
      });
      await trx.raw('SELECT pg_sleep(0.3)');
      const timing = await trx('showtime_seats')
        .where({ showtime_id: showtimeId, seat_id: boundarySeatId })
        .select(trx.raw('hold_expires_at > CURRENT_TIMESTAMP AS after_transaction_start'))
        .first();
      assert.equal(timing.after_transaction_start, true);
      const expiredInTransaction = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(expiredInTransaction.status, 200);
      assert.equal(expiredInTransaction.body.data.find((seat) => seat.seatId === boundarySeatId).status, 'available');

      const emptyRoomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'C03 Empty Room' });
      const emptyShowtimeId = await insertId(trx, 'showtimes', {
        movie_id: movieId,
        room_id: emptyRoomId,
        starts_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day'"),
        ends_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day 100 minutes'"),
        status: 'on_sale',
      });
      const empty = await request(app).get(`/api/v1/showtimes/${emptyShowtimeId}/seats`);
      assert.equal(empty.status, 200);
      assert.deepEqual(empty.body, { data: [] });
      assert.equal(empty.headers['cache-control'], 'no-store');

      await trx('movies').where({ id: movieId }).update({ archived_at: trx.fn.now() });
      const archived = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(archived.status, 404);
      assert.equal(archived.headers['cache-control'], 'no-store');
      await trx('movies').where({ id: movieId }).update({ archived_at: null });

      for (const status of SHOWTIME_STATUS_FLOW.filter((value) => value !== 'on_sale')) {
        await trx('showtimes').where({ id: showtimeId }).update({ status });
        const snapshot = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
        assert.equal(snapshot.status, 404, `Seat availability must not expose ${status} showtimes`);
        assert.equal(snapshot.body.error.code, 'RESOURCE_NOT_FOUND');
        assert.equal(snapshot.headers['cache-control'], 'no-store');
      }

      await trx('showtimes').where({ id: showtimeId }).update({
        status: 'on_sale', starts_at: trx.fn.now(),
      });
      const started = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(started.status, 404);
      assert.equal(started.body.error.code, 'RESOURCE_NOT_FOUND');
      assert.equal(started.headers['cache-control'], 'no-store');
      await trx('showtimes').where({ id: showtimeId })
        .update({ starts_at: trx.raw("CURRENT_TIMESTAMP - INTERVAL '1 minute'") });
      const past = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(past.status, 404);
      assert.equal(past.body.error.code, 'RESOURCE_NOT_FOUND');
      await trx('showtimes').where({ id: showtimeId })
        .update({ starts_at: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 day'") });

      await trx('showtime_seats').where({ showtime_id: showtimeId, seat_id: availableSeatId }).del();
      const incomplete = await request(app).get(`/api/v1/showtimes/${showtimeId}/seats`);
      assert.equal(incomplete.status, 500);
      assert.equal(incomplete.headers['cache-control'], 'no-store');
      assert.equal(incomplete.body.error.code, 'INTERNAL_SERVER_ERROR');

      const missing = await request(app).get(`/api/v1/showtimes/${randomUUID()}/seats`);
      assert.equal(missing.status, 404);
      assert.equal(missing.headers['cache-control'], 'no-store');
      assert.equal(missing.body.error.code, 'RESOURCE_NOT_FOUND');

      const invalid = await request(app).get('/api/v1/showtimes/not-a-uuid/seats');
      assert.equal(invalid.status, 400);
      assert.equal(invalid.headers['cache-control'], 'no-store');
      assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
      passed = true;
      throw rollbackSentinel;
    });
  } catch (error) {
    if (error !== rollbackSentinel) throw error;
  }
  assert.equal(passed, true);
});
