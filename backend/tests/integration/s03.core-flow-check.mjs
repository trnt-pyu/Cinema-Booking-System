import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('S-03 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;

const users = {
  admin: { id: randomUUID(), role: 'admin' },
  manager: { id: randomUUID(), role: 'manager' },
  staff: { id: randomUUID(), role: 'staff' },
  customer: { id: randomUUID(), role: 'customer' },
};
const token = (name) => bearer({ userId: users[name].id, role: users[name].role });

test('S-03 Auth -> Cinema -> Movie -> Showtime -> Guest read, with role denials', async (t) => {
  const suffix = randomUUID();
  const ids = { cinemas: [] };
  t.after(async () => {
    try {
      if (ids.showtimeId) {
        await db('showtime_seats').where({ showtime_id: ids.showtimeId }).del();
        await db('prices').where({ showtime_id: ids.showtimeId }).del();
        await db('showtimes').where({ id: ids.showtimeId }).del();
      }
      if (ids.movieId) await db('movies').where({ id: ids.movieId }).del();
      if (ids.roomId) await db('seats').where({ room_id: ids.roomId }).del();
      if (ids.roomId) await db('rooms').where({ id: ids.roomId }).del();
      await db('staff_assignments').whereIn('user_id', Object.values(users).map((u) => u.id)).del();
      if (ids.cinemas.length) await db('cinemas').whereIn('id', ids.cinemas).del();
      await db('users').whereIn('id', Object.values(users).map((u) => u.id)).del();
    } finally {
      await db.destroy();
    }
  });

  await db('users').insert(Object.values(users).map((u) => ({ id: u.id, email: `${u.id}@example.test`, password_hash: 'test', email_verified: true, role: u.role })));

  // 1. Protected routes: no token -> 401, wrong role -> 403, for every module's write endpoint.
  const writes = [
    ['post', '/api/v1/cinemas', { name: 'X', address: 'Y' }],
    ['post', '/api/v1/movies', { title: 'X', durationMinutes: 90, rating: 'P', format: '2D', language: 'vi', status: 'now_showing' }],
    ['post', '/api/v1/showtimes', { movieId: randomUUID(), roomId: randomUUID(), startsAt: '2030-01-01T10:00:00Z' }],
  ];
  for (const [method, url, body] of writes) {
    assert.equal((await request(app)[method](url).send(body)).status, 401, `${url} without token`);
    for (const role of ['customer', 'staff']) {
      assert.equal((await request(app)[method](url).set('Authorization', token(role)).send(body)).status, 403, `${url} as ${role}`);
    }
  }
  // Movies are Admin-only; Manager may not create them.
  assert.equal((await request(app).post('/api/v1/movies').set('Authorization', token('manager'))
    .send(writes[1][2])).status, 403, 'Manager must not create movies');

  // 2. Admin builds the foundation: Cinema -> Room -> Seats.
  const cinema = await request(app).post('/api/v1/cinemas').set('Authorization', token('admin'))
    .send({ name: `S03 Cinema ${suffix}`, address: 'S-03 address' });
  assert.equal(cinema.status, 201);
  ids.cinemas.push(cinema.body.data.id);
  const room = await request(app).post(`/api/v1/cinemas/${ids.cinemas[0]}/rooms`)
    .set('Authorization', token('admin')).send({ name: 'Room 1' });
  assert.equal(room.status, 201);
  ids.roomId = room.body.data.id;
  const seatsRes = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`).set('Authorization', token('admin'))
    .send({ seats: [
      { rowLabel: 'A', seatNumber: 1 },
      { rowLabel: 'A', seatNumber: 2 },
      { rowLabel: 'B', seatNumber: 1, seatType: 'vip' },
    ] });
  assert.equal(seatsRes.status, 200);
  assert.equal(seatsRes.body.data.length, 3);

  // 3. Admin creates a Movie through the API.
  const movie = await request(app).post('/api/v1/movies').set('Authorization', token('admin'))
    .send({ title: `S03 Movie ${suffix}`, durationMinutes: 100, rating: 'T13', format: '2D', language: 'Phụ đề Tiếng Việt', status: 'now_showing' });
  assertHttpResponse('/api/v1/movies','post',201,movie);
  ids.movieId = movie.body.data.id;

  // 4. Admin creates an on-sale Showtime with prices; showtime_seats come from the room's seats.
  const startsAt = '2030-06-01T10:00:00Z';
  const showtime = await request(app).post('/api/v1/showtimes').set('Authorization', token('admin'))
    .send({
      movieId: ids.movieId, roomId: ids.roomId, startsAt, status: 'on_sale',
      prices: [{ seatType: 'standard', amountVnd: 90000 }, { seatType: 'vip', amountVnd: 120000 }],
    });
  assertHttpResponse('/api/v1/showtimes','post',201,showtime);
  ids.showtimeId = showtime.body.data.id;
  const generated = await db('showtime_seats').where({ showtime_id: ids.showtimeId });
  assert.equal(generated.length, 3, 'one showtime_seat per room seat');
  assert.ok(generated.every((row) => row.status === 'available'));

  // 5. Same room, overlapping time -> schedule conflict, no orphan rows.
  const overlap = await request(app).post('/api/v1/showtimes').set('Authorization', token('admin'))
    .send({ movieId: ids.movieId, roomId: ids.roomId, startsAt: '2030-06-01T10:30:00Z', prices: [] });
  assertHttpResponse('/api/v1/showtimes','post',409,overlap);

  // 6. Guest (no token) reads the same data across modules.
  const cinemaList = await request(app).get(`/api/v1/cinemas?q=${encodeURIComponent(suffix)}`);
  assert.equal(cinemaList.status, 200);
  assert.equal(cinemaList.body.pagination.total, 1);
  const movieDetail = await request(app).get(`/api/v1/movies/${ids.movieId}`);
  assertHttpResponse('/api/v1/movies/{id}','get',200,movieDetail);
  assert.equal(movieDetail.body.data.title, `S03 Movie ${suffix}`);
  const byCinema = await request(app).get(`/api/v1/movies?cinemaId=${ids.cinemas[0]}&date=2030-06-01`);
  assert.equal(byCinema.status, 200);
  assert.ok(byCinema.body.data.some((m) => m.id === ids.movieId), 'movie appears under its cinema/date filter');
  const showtimes = await request(app).get(`/api/v1/showtimes?movieId=${ids.movieId}&cinemaId=${ids.cinemas[0]}`);
  assertHttpResponse('/api/v1/showtimes','get',200,showtimes);
  assert.deepEqual(showtimes.body.data.map((s) => s.id), [ids.showtimeId]);
  const prices = await request(app).get(`/api/v1/prices?showtimeId=${ids.showtimeId}`);
  assertHttpResponse('/api/v1/prices','get',200,prices);
  assert.deepEqual(prices.body.data.map((p) => p.amountVnd).sort((a, b) => a - b), [90000, 120000]);
  const seatMap = await request(app).get(`/api/v1/showtimes/${ids.showtimeId}/seats`);
  assert.equal(seatMap.status, 200);
  const flat = JSON.stringify(seatMap.body);
  assert.ok(!/guest_email|password|@example/.test(flat), 'seat map exposes no personal data');

  // 7. Manager scope (A-07): a Manager of ANOTHER cinema cannot schedule here; the assigned Manager can.
  const other = await request(app).post('/api/v1/cinemas').set('Authorization', token('admin'))
    .send({ name: `S03 Other ${suffix}`, address: 'Other' });
  assert.equal(other.status, 201);
  ids.cinemas.push(other.body.data.id);
  await db('staff_assignments').insert({ user_id: users.manager.id, role: 'manager', cinema_id: ids.cinemas[1] });
  const foreign = await request(app).post('/api/v1/showtimes').set('Authorization', token('manager'))
    .send({ movieId: ids.movieId, roomId: ids.roomId, startsAt: '2030-06-02T10:00:00Z', prices: [] });
  assert.equal(foreign.status, 403, 'Manager of another cinema must be refused');
  await db('staff_assignments').insert({ user_id: users.manager.id, role: 'manager', cinema_id: ids.cinemas[0] });
  const own = await request(app).post('/api/v1/showtimes').set('Authorization', token('manager'))
    .send({ movieId: ids.movieId, roomId: ids.roomId, startsAt: '2030-06-02T10:00:00Z', prices: [] });
  assert.equal(own.status, 201, JSON.stringify(own.body));
  await db('showtime_seats').where({ showtime_id: own.body.data.id }).del();
  await db('showtimes').where({ id: own.body.data.id }).del();

  // 8. Referential integrity: a room/cinema in use cannot be deleted.
  assert.equal((await request(app).delete(`/api/v1/rooms/${ids.roomId}`).set('Authorization', token('admin'))).status, 409);
  assert.equal((await request(app).delete(`/api/v1/cinemas/${ids.cinemas[0]}`).set('Authorization', token('admin'))).status, 409);
});
