/**
 * Role B: Real PostgreSQL integration check for GET /api/v1/movies cinemaId/date filters.
 * Verifies only movies with `on_sale` showtimes appear when filtering by cinemaId or date,
 * excluding movies that only have `draft` or `started` showtimes.
 * Explicitly restricted to an isolated database named cinema_test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/movie.filter-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
const parsed = new URL(connection);
if (decodeURIComponent(parsed.pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test movie filters against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });

async function insertId(table, row) {
  const [result] = await db(table).insert(row).returning('id');
  return result.id;
}

test('Role B: GET /api/v1/movies excludes movies with only draft or started showtimes when filtering by cinemaId or date', async (t) => {
  const suffix = randomUUID().slice(0, 8);
  const fixtures = { cinemaId: null, roomId: null, movieIds: [], showtimeIds: [] };

  t.after(async () => {
    try {
      if (fixtures.showtimeIds.length > 0) {
        await db('showtimes').whereIn('id', fixtures.showtimeIds).del();
      }
      if (fixtures.movieIds.length > 0) {
        await db('movies').whereIn('id', fixtures.movieIds).del();
      }
      if (fixtures.roomId) {
        await db('rooms').where({ id: fixtures.roomId }).del();
      }
      if (fixtures.cinemaId) {
        await db('cinemas').where({ id: fixtures.cinemaId }).del();
      }
    } finally {
      await db.destroy();
    }
  });

  fixtures.cinemaId = await insertId('cinemas', {
    name: `B-MovieFilter CI ${suffix}`,
    address: 'Isolated test cinema',
  });
  fixtures.roomId = await insertId('rooms', {
    cinema_id: fixtures.cinemaId,
    name: `Filter Room ${suffix}`,
  });

  const draftMovieId = await insertId('movies', {
    title: `Draft Only ${suffix}`,
    duration_minutes: 100,
    status: 'now_showing',
  });
  const startedMovieId = await insertId('movies', {
    title: `Started Only ${suffix}`,
    duration_minutes: 110,
    status: 'now_showing',
  });
  const onSaleMovieId = await insertId('movies', {
    title: `OnSale Mixed ${suffix}`,
    duration_minutes: 120,
    status: 'now_showing',
  });
  fixtures.movieIds.push(draftMovieId, startedMovieId, onSaleMovieId);

  const showtimesToInsert = [
    {
      movie_id: draftMovieId,
      room_id: fixtures.roomId,
      starts_at: '2030-08-15T10:00:00+07:00',
      ends_at: '2030-08-15T11:40:00+07:00',
      status: 'draft',
    },
    {
      movie_id: startedMovieId,
      room_id: fixtures.roomId,
      starts_at: '2030-08-15T13:00:00+07:00',
      ends_at: '2030-08-15T14:50:00+07:00',
      status: 'started',
    },
    {
      movie_id: onSaleMovieId,
      room_id: fixtures.roomId,
      starts_at: '2030-08-15T15:30:00+07:00',
      ends_at: '2030-08-15T17:30:00+07:00',
      status: 'draft',
    },
    {
      movie_id: onSaleMovieId,
      room_id: fixtures.roomId,
      starts_at: '2030-08-15T18:00:00+07:00',
      ends_at: '2030-08-15T20:00:00+07:00',
      status: 'on_sale',
    },
  ];
  for (const row of showtimesToInsert) {
    fixtures.showtimeIds.push(await insertId('showtimes', row));
  }

  const app = createApp({ database: db });

  const byCinema = await request(app).get(`/api/v1/movies?cinemaId=${fixtures.cinemaId}&limit=50`);
  assert.equal(byCinema.status, 200);
  assert.deepEqual(byCinema.body.data.map((m) => m.id), [onSaleMovieId]);

  const byDate = await request(app).get(`/api/v1/movies?date=2030-08-15&q=${encodeURIComponent(suffix)}&limit=50`);
  assert.equal(byDate.status, 200);
  assert.deepEqual(byDate.body.data.map((m) => m.id), [onSaleMovieId]);

  const byBoth = await request(app).get(`/api/v1/movies?cinemaId=${fixtures.cinemaId}&date=2030-08-15&limit=50`);
  assert.equal(byBoth.status, 200);
  assert.deepEqual(byBoth.body.data.map((m) => m.id), [onSaleMovieId]);

  const byUpperCinema = await request(app).get(`/api/v1/movies?cinemaId=${fixtures.cinemaId.toUpperCase()}&limit=50`);
  assert.equal(byUpperCinema.status, 200);
  assert.deepEqual(byUpperCinema.body.data.map((m) => m.id), [onSaleMovieId]);
});
