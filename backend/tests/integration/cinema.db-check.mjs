import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import knex from 'knex';
import { createApp } from '../../src/app.js';
import { CinemaRepository } from '../../src/modules/cinema/cinema.repository.js';
import { CinemaService } from '../../src/modules/cinema/cinema.service.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('A-05 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 4 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
const adminId = randomUUID();
const customerId = randomUUID();
const admin = bearer({ userId: adminId, role: 'admin' });
const customer = bearer({ userId: customerId, role: 'customer' });

async function insertId(table, values) {
  const [row] = await db(table).insert(values).returning('id');
  return row.id;
}

test('A-05 cinema/room/seat CRUD, auth and referenced deletes on PostgreSQL', async (t) => {
  const suffix = randomUUID();
  const ids = {};
  t.after(async () => {
    try {
      if (ids.showtimeId) await db('showtimes').where({ id: ids.showtimeId }).del();
      if (ids.movieId) await db('movies').where({ id: ids.movieId }).del();
      if (ids.roomId) await db('seats').where({ room_id: ids.roomId }).del();
      if (ids.roomId) await db('rooms').where({ id: ids.roomId }).del();
      if (ids.cinemaId) await db('cinemas').where({ id: ids.cinemaId }).del();
      await db('users').whereIn('id', [adminId, customerId]).del();
    } finally {
      await db.destroy();
    }
  });

  // Isolated rollback: prove discovery hides exactly the unchanged foundation row, not operator edits.
  const rollback = new Error('fixture discovery test rollback');
  await assert.rejects(db.transaction(async (trx) => {
    const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
    const seed = { id, name: 'Rạp mẫu A', address: 'Dữ liệu mẫu' };
    await trx('cinemas').insert(seed).onConflict('id').merge({ name: seed.name, address: seed.address });
    const hidden = new CinemaRepository(trx, { hideFoundationFixture: true });
    const visible = new CinemaRepository(trx, { hideFoundationFixture: false });
    const service = new CinemaService(hidden);
    assert.equal((await visible.findCinemas({ q: seed.name })).rows.some(row => row.id === id), true);
    assert.equal((await hidden.findCinemas({ q: seed.name })).rows.some(row => row.id === id), false);
    assert.equal((await visible.findCinemas({ q: seed.name })).total - (await hidden.findCinemas({ q: seed.name })).total, 1);
    await assert.rejects(service.getCinema(id), { status: 404 });
    await assert.rejects(service.listRooms(id), { status: 404 });
    assert.equal((await hidden.findCinemaById(id)).id, id);
    const room = randomUUID();
    await trx('rooms').insert({ id: room, name: 'Foundation QA', cinema_id: id });
    await assert.rejects(service.listSeats(room), { status: 404 });
    assert.equal((await hidden.findRoomById(room)).id, room);
    await trx('cinemas').where({ id }).update({ address: null });
    assert.equal((await service.getCinema(id)).data.id, id);
    assert.deepEqual((await service.listSeats(room)).data, []);
    throw rollback;
  }), error => error === rollback);

  await db('users').insert([adminId, customerId].map((id, index) => ({
    id,
    email: `${id}@example.test`,
    password_hash: 'test',
    role: index ? 'customer' : 'admin',
    email_verified: true,
  })));
  const unauthorized = await request(app).post('/api/v1/cinemas').send({ name: 'X', address: 'Y' });
  assert.equal(unauthorized.status, 401);

  const forbidden = await request(app).post('/api/v1/cinemas')
    .set('Authorization', customer).send({ name: 'X', address: 'Y' });
  assert.equal(forbidden.status, 403);

  const cinema = await request(app).post('/api/v1/cinemas')
    .set('Authorization', admin).send({ name: `A05 Cinema ${suffix}`, address: 'Test address' });
  assert.equal(cinema.status, 201);
  ids.cinemaId = cinema.body.data.id;

  const list = await request(app).get(`/api/v1/cinemas?q=${encodeURIComponent(suffix)}`);
  assert.equal(list.status, 200);
  assert.ok(list.body.pagination.total >= 1);

  const room = await request(app).post(`/api/v1/cinemas/${ids.cinemaId}/rooms`)
    .set('Authorization', admin).send({ name: 'Room 1' });
  assert.equal(room.status, 201);
  ids.roomId = room.body.data.id;

  const duplicateRoom = await request(app).post(`/api/v1/cinemas/${ids.cinemaId}/rooms`)
    .set('Authorization', admin).send({ name: 'Room 1' });
  assert.equal(duplicateRoom.status, 409);

  const missingCinema = await request(app).post(`/api/v1/cinemas/${randomUUID()}/rooms`)
    .set('Authorization', admin).send({ name: 'Ghost' });
  assert.equal(missingCinema.status, 404);

  const updateCinema = await request(app).patch(`/api/v1/cinemas/${ids.cinemaId}`)
    .set('Authorization', admin).send({ name: `A05 Cinema ${suffix} updated` });
  assert.equal(updateCinema.status, 200);
  assert.equal(updateCinema.body.data.name, `A05 Cinema ${suffix} updated`);

  const updateRoom = await request(app).patch(`/api/v1/rooms/${ids.roomId}`)
    .set('Authorization', admin).send({ name: 'Room 1 updated' });
  assert.equal(updateRoom.status, 200);
  assert.equal(updateRoom.body.data.name, 'Room 1 updated');

  const seats = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin)
    .send({ seats: [{ rowLabel: 'A', seatNumber: 1 }, { rowLabel: 'A', seatNumber: 2, seatType: 'vip' }] });
  assert.equal(seats.status, 200);
  assert.equal(seats.body.data.length, 2);

  const firstCouple = randomUUID();
  const secondCouple = randomUUID();
  const loneCouple = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin)
    .send({ seats: [{ id: firstCouple, rowLabel: 'B', seatNumber: 1, seatType: 'couple', couplePairId: secondCouple }] });
  assert.equal(loneCouple.status, 400);
  const couples = await request(app).post(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin)
    .send({ seats: [
      { id: firstCouple, rowLabel: 'B', seatNumber: 1, seatType: 'couple', couplePairId: secondCouple },
      { id: secondCouple, rowLabel: 'B', seatNumber: 2, seatType: 'couple', couplePairId: firstCouple },
    ] });
  assert.equal(couples.status, 200);
  assert.equal(couples.body.data.find((seat) => seat.id === firstCouple).couplePairId, secondCouple);
  const persisted = await db('seats').where({ id: secondCouple }).first();
  assert.equal(persisted.couple_pair_id, firstCouple);

  const duplicateSeats = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin)
    .send({ seats: [{ rowLabel: 'A', seatNumber: 1 }, { rowLabel: 'A', seatNumber: 1 }] });
  assert.equal(duplicateSeats.status, 400);

  const overflowSeat = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin)
    .send({ seats: [{ rowLabel: 'A', seatNumber: 2147483648 }] });
  assert.equal(overflowSeat.status, 400);

  const publicSeats = await request(app).get(`/api/v1/rooms/${ids.roomId}/seats`);
  assert.equal(publicSeats.status, 200);
  assert.equal(publicSeats.body.data.length, 2);

  ids.movieId = await insertId('movies', { title: `A05 Movie ${suffix}`, duration_minutes: 100 });
  ids.showtimeId = await insertId('showtimes', {
    movie_id: ids.movieId,
    room_id: ids.roomId,
    starts_at: '2030-01-01T10:00:00Z',
    ends_at: '2030-01-01T11:40:00Z',
  });

  const deleteRoomBlocked = await request(app).delete(`/api/v1/rooms/${ids.roomId}`)
    .set('Authorization', admin);
  assert.equal(deleteRoomBlocked.status, 409);

  const replaceSeatsBlocked = await request(app).put(`/api/v1/rooms/${ids.roomId}/seats`)
    .set('Authorization', admin).send({ seats: [{ rowLabel: 'B', seatNumber: 1 }] });
  assert.equal(replaceSeatsBlocked.status, 409);

  const deleteCinemaBlocked = await request(app).delete(`/api/v1/cinemas/${ids.cinemaId}`)
    .set('Authorization', admin);
  assert.equal(deleteCinemaBlocked.status, 409);

  await db('showtimes').where({ id: ids.showtimeId }).del();
  ids.showtimeId = null;

  const deleteRoom = await request(app).delete(`/api/v1/rooms/${ids.roomId}`).set('Authorization', admin);
  assert.equal(deleteRoom.status, 200);
  assert.ok(deleteRoom.body.data.message);
  ids.roomId = null;

  const deleteCinema = await request(app).delete(`/api/v1/cinemas/${ids.cinemaId}`).set('Authorization', admin);
  assert.equal(deleteCinema.status, 200);
  assert.ok(deleteCinema.body.data.message);
  ids.cinemaId = null;
});
