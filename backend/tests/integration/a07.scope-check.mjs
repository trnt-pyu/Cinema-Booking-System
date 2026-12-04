import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') throw new Error('A-07 tests require cinema_test');
const db = knex({ client: 'pg', connection });

test('A-07 scopes reports, showtime updates and prices to live assignments', async (t) => {
  t.after(async () => db.destroy());
  const rollback = new Error('ROLLBACK_A07_SCOPE_FIXTURE');
  try {
    await db.transaction(async (trx) => {
      const manager = randomUUID(), movie = randomUUID(), allowed = randomUUID(), outside = randomUUID();
      const allowedRoom = randomUUID(), outsideRoom = randomUUID(), allowedShow = randomUUID(), outsideShow = randomUUID();
      await trx('users').insert({ id: manager, email: `${manager}@example.test`, password_hash: 'test', email_verified: true, role: 'manager' });
      await trx('cinemas').insert([{ id: allowed, name: 'Allowed' }, { id: outside, name: 'Outside' }]);
      await trx('staff_assignments').insert({ user_id: manager, cinema_id: allowed, role: 'manager' });
      await trx('rooms').insert([{ id: allowedRoom, cinema_id: allowed, name: 'Allowed room' }, { id: outsideRoom, cinema_id: outside, name: 'Outside room' }]);
      await trx('movies').insert({ id: movie, title: 'A07 test', duration_minutes: 100 });
      await trx('showtimes').insert([
        { id: allowedShow, movie_id: movie, room_id: allowedRoom, starts_at: '2030-07-10T10:00:00Z', ends_at: '2030-07-10T11:40:00Z' },
        { id: outsideShow, movie_id: movie, room_id: outsideRoom, starts_at: '2030-07-10T10:00:00Z', ends_at: '2030-07-10T11:40:00Z' },
      ]);
      await trx('bookings').insert([
        { showtime_id: allowedShow, reference_code: `allowed-${randomUUID()}`, status: 'confirmed', total_amount_vnd: 100000 },
        { showtime_id: outsideShow, reference_code: `outside-${randomUUID()}`, status: 'confirmed', total_amount_vnd: 900000 },
      ]);
      const [outsidePrice] = await trx('prices').insert({ showtime_id: outsideShow, seat_type: 'vip', amount_vnd: 50000 }).returning('id');
      const app = createApp({ database: trx });
      app.locals.jwtSecret = TEST_JWT_SECRET;
      const token = bearer({ userId: manager, role: 'manager', cinemaId: outside });
      const get = (path) => request(app).get(path).set('Authorization', token);
      const revenue = await get(`/api/v1/reports/revenue?cinemaId=${allowed}`);
      assert.equal(revenue.status, 200);
      assert.equal(revenue.body.data.summary.totalRevenueVnd, 100000);
      const occupancy = await get(`/api/v1/reports/occupancy?cinemaId=${allowed}`);
      assert.equal(occupancy.status, 200);
      assert.deepEqual(occupancy.body.data.byShowtime.map((row) => row.showtimeId), [allowedShow]);
      for (const path of ['revenue', 'occupancy']) {
        assert.equal((await get(`/api/v1/reports/${path}?cinemaId=${outside}`).set('X-Cinema-Id', outside)).status, 403);
      }
      const patch = (path, data) => request(app).patch(path).set('Authorization', token).send(data);
      assert.equal((await patch(`/api/v1/showtimes/${outsideShow}`, { cleaningBufferMinutes: 20 })).status, 403);
      assert.equal((await patch(`/api/v1/showtimes/${allowedShow}`, { roomId: outsideRoom })).status, 403);
      assert.equal((await patch(`/api/v1/showtimes/${allowedShow}`, { cleaningBufferMinutes: 20 })).status, 200);
      assert.equal((await request(app).post('/api/v1/prices').set('Authorization', token).send({ showtimeId: outsideShow, seatType: 'standard', amountVnd: 100 })).status, 403);
      const created = await request(app).post('/api/v1/prices').set('Authorization', token).send({ showtimeId: allowedShow, seatType: 'standard', amountVnd: 100 });
      assert.equal(created.status, 201);
      assert.equal((await patch(`/api/v1/prices/${outsidePrice.id}`, { amountVnd: 200 })).status, 403);
      assert.equal((await patch(`/api/v1/prices/${created.body.data.id}`, { amountVnd: 200 })).status, 200);
      await trx('staff_assignments').insert({ user_id: manager, cinema_id: outside, role: 'manager' });
      const allRevenue = await get('/api/v1/reports/revenue');
      assert.equal(allRevenue.status, 200);
      assert.equal(allRevenue.body.data.summary.totalRevenueVnd, 1000000);
      const allOccupancy = await get('/api/v1/reports/occupancy');
      assert.equal(allOccupancy.status, 200);
      assert.deepEqual(new Set(allOccupancy.body.data.byShowtime.map((row) => row.showtimeId)), new Set([allowedShow, outsideShow]));
      await trx('staff_assignments').where({ user_id: manager, cinema_id: outside }).del();
      assert.equal((await get('/api/v1/reports/revenue')).body.data.summary.totalRevenueVnd, 100000);
      assert.deepEqual((await get('/api/v1/reports/occupancy')).body.data.byShowtime.map((row) => row.showtimeId), [allowedShow]);
      await trx('staff_assignments').where({ user_id: manager, cinema_id: allowed }).del();
      assert.equal((await get(`/api/v1/reports/revenue?cinemaId=${allowed}`)).status, 403);
      assert.equal((await patch(`/api/v1/prices/${created.body.data.id}`, { amountVnd: 300 })).status, 403);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
