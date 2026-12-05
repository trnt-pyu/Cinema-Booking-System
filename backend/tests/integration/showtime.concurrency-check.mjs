/**
 * Role B: Real PostgreSQL Showtime Concurrency, Status Transition & Room-Change Data Integrity tests.
 * Explicitly restricted to an isolated database named cinema_test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/showtime.concurrency-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { TEST_JWT_SECRET, bearer } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
const parsed = new URL(connection);
if (decodeURIComponent(parsed.pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test Showtime concurrency against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });

async function insertId(table, row) {
  const [result] = await db(table).insert(row).returning('id');
  return result.id;
}

test('Role B: PostgreSQL FOR UPDATE prevents concurrent overlapping showtimes, enforces strict status flow, and protects sold/held seats on room change', async (t) => {
  const fixtures = { cinemaId: null, roomIds: [], movieId: null, bookingIds: [], adminUserId: randomUUID() };
  const adminAuth = bearer({ userId: fixtures.adminUserId, role: 'admin' });

  t.after(async () => {
    try {
      if (fixtures.bookingIds.length > 0) {
        await db('tickets').whereIn('booking_id', fixtures.bookingIds).del();
        await db('booking_seats').whereIn('booking_id', fixtures.bookingIds).del();
        await db('bookings').whereIn('id', fixtures.bookingIds).del();
      }
      if (fixtures.roomIds.length > 0) {
        const showtimeRows = await db('showtimes').whereIn('room_id', fixtures.roomIds).select('id');
        const stIds = showtimeRows.map((r) => r.id);
        if (stIds.length > 0) {
          await db('showtime_seats').whereIn('showtime_id', stIds).del();
          await db('prices').whereIn('showtime_id', stIds).del();
          await db('showtimes').whereIn('id', stIds).del();
        }
        await db('seats').whereIn('room_id', fixtures.roomIds).del();
        await db('rooms').whereIn('id', fixtures.roomIds).del();
      }
      if (fixtures.movieId) await db('movies').where({ id: fixtures.movieId }).del();
      if (fixtures.cinemaId) await db('cinemas').where({ id: fixtures.cinemaId }).del();
      await db('users').where({ id: fixtures.adminUserId }).del();
    } finally {
      await db.destroy();
    }
  });

  await db('users').insert({
    id: fixtures.adminUserId,
    email: `role-b-admin-${fixtures.adminUserId}@example.test`,
    password_hash: 'integration-only-unused-hash',
    role: 'admin',
    email_verified: true,
  });

  fixtures.cinemaId = await insertId('cinemas', {
    name: `B-Concurrency CI ${randomUUID()}`,
    address: 'Isolated test cinema',
  });
  const room1Id = await insertId('rooms', {
    cinema_id: fixtures.cinemaId,
    name: 'Concurrency Room 1',
  });
  const room2Id = await insertId('rooms', {
    cinema_id: fixtures.cinemaId,
    name: 'Concurrency Room 2',
  });
  fixtures.roomIds.push(room1Id, room2Id);

  await db('seats').insert([
    { room_id: room1Id, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: room1Id, row_label: 'A', seat_number: 2, seat_type: 'vip' },
    { room_id: room2Id, row_label: 'B', seat_number: 1, seat_type: 'standard' },
    { room_id: room2Id, row_label: 'B', seat_number: 2, seat_type: 'vip' },
    { room_id: room2Id, row_label: 'B', seat_number: 3, seat_type: 'couple' },
  ]);
  fixtures.movieId = await insertId('movies', {
    title: 'Concurrency Test Movie',
    duration_minutes: 120,
    status: 'now_showing',
  });

  // Real Express app wired to real PostgreSQL (no mock showtimeService):
  // Every HTTP request instantiates a fresh ShowtimeService + ShowtimeRepository,
  // so concurrency safety depends strictly on PostgreSQL `SELECT ... FROM rooms WHERE id = ? FOR UPDATE`.
  const app = createApp({ database: db });
  app.locals.jwtSecret = TEST_JWT_SECRET;

  // 1) Fire 4 overlapping POST /api/v1/showtimes requests simultaneously for the same room
  const startsAtList = [
    '2030-07-10T10:00:00+07:00',
    '2030-07-10T10:15:00+07:00',
    '2030-07-10T10:30:00+07:00',
    '2030-07-10T11:00:00+07:00',
  ];

  const responses = await Promise.all(
    startsAtList.map((startsAt) =>
      request(app)
        .post('/api/v1/showtimes')
        .set('Authorization', adminAuth)
        .send({
          movieId: fixtures.movieId,
          roomId: room1Id,
          startsAt,
          cleaningBufferMinutes: 15,
          prices: [{ seatType: 'standard', amountVnd: 90000 }],
        })),
  );

  const created = responses.filter((r) => r.status === 201);
  const conflicts = responses.filter((r) => r.status === 409);

  assert.equal(created.length, 1, `Expected exactly 1 created showtime, got statuses: ${responses.map((r) => r.status)}`);
  assert.equal(conflicts.length, 3, `Expected 3 conflict responses, got statuses: ${responses.map((r) => r.status)}`);
  for (const res of conflicts) {
    assert.equal(res.body?.error?.code, 'SHOWTIME_OVERLAP');
  }

  // Verify database state has strictly 1 row for room1
  const dbRows = await db('showtimes').where({ room_id: room1Id }).select('id', 'status');
  assert.equal(dbRows.length, 1);
  const showtimeId = dbRows[0].id;
  assert.equal(dbRows[0].status, 'draft');

  // 2) Draft showtime with no held/sold seats CAN safely change room from room1 -> room2
  const draftRoomChange = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}`)
    .set('Authorization', adminAuth)
    .send({ roomId: room2Id });
  assert.equal(draftRoomChange.status, 200);
  const seatsAfterDraftMove = await db('showtime_seats').where({ showtime_id: showtimeId }).select('id', 'status');
  assert.equal(seatsAfterDraftMove.length, 3, 'Expected showtime_seats synced to room2 (3 seats)');

  // 3) Verify strict step-by-step status flow against real PostgreSQL
  const skipToStarted = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}/status`)
    .set('Authorization', adminAuth)
    .send({ status: 'started' });
  assert.equal(skipToStarted.status, 422);
  assert.equal(skipToStarted.body?.error?.code, 'INVALID_STATUS_TRANSITION');

  // Move draft -> on_sale
  const toOnSale = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}/status`)
    .set('Authorization', adminAuth)
    .send({ status: 'on_sale' });
  assert.equal(toOnSale.status, 200);

  // 4) Create real sold seat + booking_seats + ticket, then attempt room change:
  // Must be rejected with 409 ROOM_CHANGE_NOT_ALLOWED (never 500 FK error) and leave all seat/booking/ticket rows intact!
  const targetShowtimeSeatId = seatsAfterDraftMove[0].id;
  await db('showtime_seats').where({ id: targetShowtimeSeatId }).update({ status: 'sold' });

  const bookingId = await insertId('bookings', {
    showtime_id: showtimeId,
    reference_code: `BK-RC-${randomUUID().slice(0, 8)}`,
    guest_email: 'integrity@test.local',
    status: 'confirmed',
    total_amount_vnd: 90000,
  });
  fixtures.bookingIds.push(bookingId);

  const bookingSeatId = await insertId('booking_seats', {
    booking_id: bookingId,
    showtime_seat_id: targetShowtimeSeatId,
    unit_price_vnd: 90000,
  });

  const ticketId = await insertId('tickets', {
    booking_id: bookingId,
    booking_seat_id: bookingSeatId,
    qr_token_hash: `hash-${randomUUID()}`,
    status: 'valid',
  });

  const rejectedRoomChange = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}`)
    .set('Authorization', adminAuth)
    .send({ roomId: room1Id });
  assert.equal(rejectedRoomChange.status, 409);
  assert.equal(rejectedRoomChange.body?.error?.code, 'ROOM_CHANGE_NOT_ALLOWED');

  // Confirm DB integrity: room_id, showtime_seats, booking_seats, and tickets are completely unchanged
  const stAfter = await db('showtimes').where({ id: showtimeId }).first('room_id');
  assert.equal(stAfter.room_id, room2Id);

  const seatAfter = await db('showtime_seats').where({ id: targetShowtimeSeatId }).first('status');
  assert.equal(seatAfter.status, 'sold');

  const bsAfter = await db('booking_seats').where({ id: bookingSeatId }).first('showtime_seat_id');
  assert.equal(bsAfter.showtime_seat_id, targetShowtimeSeatId);

  const ticketAfter = await db('tickets').where({ id: ticketId }).first('status');
  assert.equal(ticketAfter.status, 'valid');

  // 5) Finish lifecycle on_sale -> started -> completed and ensure completed showtime cannot be edited
  for (const nextStatus of ['started', 'completed']) {
    const res = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', adminAuth)
      .send({ status: nextStatus });
    assert.equal(res.status, 200);
    assert.equal(res.body?.data?.status, nextStatus);
  }

  const editCompleted = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}`)
    .set('Authorization', adminAuth)
    .send({ startsAt: '2030-07-10T15:00:00+07:00' });
  assert.equal(editCompleted.status, 422);
  assert.equal(editCompleted.body?.error?.code, 'INVALID_STATUS_TRANSITION');
});
