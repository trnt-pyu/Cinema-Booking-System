/**
 * Role B: Real PostgreSQL Showtime Concurrency & Status Transition integration tests.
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
const adminAuth = bearer({ role: 'admin' });

async function insertId(table, row) {
  const [result] = await db(table).insert(row).returning('id');
  return result.id;
}

test('Role B: PostgreSQL FOR UPDATE prevents concurrent overlapping showtimes and enforces strict status flow', async (t) => {
  const fixtures = { cinemaId: null, roomId: null, movieId: null };

  t.after(async () => {
    try {
      if (fixtures.roomId) {
        const showtimeRows = await db('showtimes').where({ room_id: fixtures.roomId }).select('id');
        const stIds = showtimeRows.map((r) => r.id);
        if (stIds.length > 0) {
          await db('showtime_seats').whereIn('showtime_id', stIds).del();
          await db('prices').whereIn('showtime_id', stIds).del();
          await db('showtimes').whereIn('id', stIds).del();
        }
        await db('seats').where({ room_id: fixtures.roomId }).del();
        await db('rooms').where({ id: fixtures.roomId }).del();
      }
      if (fixtures.movieId) await db('movies').where({ id: fixtures.movieId }).del();
      if (fixtures.cinemaId) await db('cinemas').where({ id: fixtures.cinemaId }).del();
    } finally {
      await db.destroy();
    }
  });

  fixtures.cinemaId = await insertId('cinemas', {
    name: `B-Concurrency CI ${randomUUID()}`,
    address: 'Isolated test cinema',
  });
  fixtures.roomId = await insertId('rooms', {
    cinema_id: fixtures.cinemaId,
    name: 'Concurrency Room 1',
  });
  await db('seats').insert([
    { room_id: fixtures.roomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: fixtures.roomId, row_label: 'A', seat_number: 2, seat_type: 'vip' },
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
          roomId: fixtures.roomId,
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

  // Verify database state has strictly 1 row for this room
  const dbRows = await db('showtimes').where({ room_id: fixtures.roomId }).select('id', 'status');
  assert.equal(dbRows.length, 1);
  const showtimeId = dbRows[0].id;
  assert.equal(dbRows[0].status, 'draft');

  // 2) Verify strict step-by-step status flow against real PostgreSQL
  const skipToStarted = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}/status`)
    .set('Authorization', adminAuth)
    .send({ status: 'started' });
  assert.equal(skipToStarted.status, 422);
  assert.equal(skipToStarted.body?.error?.code, 'INVALID_STATUS_TRANSITION');

  for (const nextStatus of ['on_sale', 'started', 'completed']) {
    const res = await request(app)
      .patch(`/api/v1/showtimes/${showtimeId}/status`)
      .set('Authorization', adminAuth)
      .send({ status: nextStatus });
    assert.equal(res.status, 200);
    assert.equal(res.body?.data?.status, nextStatus);
  }

  // Cannot edit a completed showtime
  const editCompleted = await request(app)
    .patch(`/api/v1/showtimes/${showtimeId}`)
    .set('Authorization', adminAuth)
    .send({ startsAt: '2030-07-10T15:00:00+07:00' });
  assert.equal(editCompleted.status, 422);
  assert.equal(editCompleted.body?.error?.code, 'INVALID_STATUS_TRANSITION');
});
