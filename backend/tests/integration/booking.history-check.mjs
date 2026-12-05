import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { signTestToken, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;

test('booking history is private, no-store, and paginated for the authenticated Customer', async (t) => {
  const tag = randomUUID();
  const users = [];
  let cinema;
  let room;
  let movie;
  let showtime;
  let seat;
  let showtimeSeat;
  const bookingIds = [];

  t.after(async () => {
    if (bookingIds.length) {
      await db('booking_seats').whereIn('booking_id', bookingIds).del();
      await db('bookings').whereIn('id', bookingIds).del();
    }
    if (showtimeSeat) await db('showtime_seats').where({ id: showtimeSeat.id }).del();
    if (showtime) {
      await db('prices').where({ showtime_id: showtime.id }).del();
      await db('showtimes').where({ id: showtime.id }).del();
    }
    if (seat) await db('seats').where({ id: seat.id }).del();
    if (room) await db('rooms').where({ id: room.id }).del();
    if (cinema) await db('cinemas').where({ id: cinema.id }).del();
    if (movie) await db('movies').where({ id: movie.id }).del();
    if (users.length) await db('users').whereIn('id', users.map((user) => user.id)).del();
    await db.destroy();
  });

  const insertedUsers = await db('users').insert([
    { email: `history-a-${tag}@example.invalid`, password_hash: 'test-only', role: 'customer', email_verified: true },
    { email: `history-b-${tag}@example.invalid`, password_hash: 'test-only', role: 'customer', email_verified: true },
    { email: `history-staff-${tag}@example.invalid`, password_hash: 'test-only', role: 'staff', email_verified: true },
    { email: `history-manager-${tag}@example.invalid`, password_hash: 'test-only', role: 'manager', email_verified: true },
    { email: `history-admin-${tag}@example.invalid`, password_hash: 'test-only', role: 'admin', email_verified: true },
  ]).returning(['id', 'role']);
  users.push(...insertedUsers);
  const customerA = users[0];
  const customerB = users[1];

  [cinema] = await db('cinemas').insert({ name: `History ${tag}`, address: 'Synthetic test' }).returning(['id']);
  [room] = await db('rooms').insert({ cinema_id: cinema.id, name: `History ${tag}` }).returning(['id']);
  [movie] = await db('movies').insert({ title: `History ${tag}`, duration_minutes: 100 }).returning(['id']);
  [showtime] = await db('showtimes').insert({
    movie_id: movie.id,
    room_id: room.id,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning(['id']);
  [seat] = await db('seats').insert({
    room_id: room.id,
    row_label: 'A',
    seat_number: 1,
    seat_type: 'standard',
  }).returning(['id']);
  [showtimeSeat] = await db('showtime_seats').insert({
    showtime_id: showtime.id,
    seat_id: seat.id,
    status: 'sold',
  }).returning(['id']);

  const [olderBooking, newerBooking, otherCustomerBooking] = await db('bookings').insert([
    {
      user_id: customerA.id,
      showtime_id: showtime.id,
      reference_code: `HISTORY-A1-${tag}`,
      status: 'confirmed',
      total_amount_vnd: 85000,
      created_at: new Date(Date.now() - 60000),
    },
    {
      user_id: customerA.id,
      showtime_id: showtime.id,
      reference_code: `HISTORY-A2-${tag}`,
      status: 'pending',
      total_amount_vnd: 85000,
      created_at: new Date(),
    },
    {
      user_id: customerB.id,
      showtime_id: showtime.id,
      reference_code: `HISTORY-B-${tag}`,
      status: 'confirmed',
      total_amount_vnd: 85000,
    },
  ]).returning(['id']);
  bookingIds.push(olderBooking.id, newerBooking.id, otherCustomerBooking.id);
  await db('booking_seats').insert({
    booking_id: newerBooking.id,
    showtime_seat_id: showtimeSeat.id,
    unit_price_vnd: 85000,
  });

  const customerToken = signTestToken({ userId: customerA.id, role: 'customer' });
  const firstPage = await request(app)
    .get('/api/v1/bookings/me?page=1&limit=1')
    .set('Authorization', `Bearer ${customerToken}`);
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.headers['cache-control'], 'no-store');
  assert.deepEqual(firstPage.body.data.map((booking) => booking.referenceCode), [`HISTORY-A2-${tag}`]);
  assert.deepEqual(firstPage.body.data[0].seats, ['A1']);
  assert.deepEqual(firstPage.body.pagination, { page: 1, limit: 1, total: 2, totalPages: 2 });

  const secondPage = await request(app)
    .get('/api/v1/bookings/me?page=2&limit=1')
    .set('Authorization', `Bearer ${customerToken}`);
  assert.equal(secondPage.status, 200);
  assert.deepEqual(secondPage.body.data.map((booking) => booking.referenceCode), [`HISTORY-A1-${tag}`]);

  const otherCustomer = await request(app)
    .get('/api/v1/bookings/me')
    .set('Authorization', `Bearer ${signTestToken({ userId: customerB.id, role: 'customer' })}`);
  assert.equal(otherCustomer.status, 200);
  assert.equal(otherCustomer.headers['cache-control'], 'no-store');
  assert.deepEqual(otherCustomer.body.data.map((booking) => booking.referenceCode), [`HISTORY-B-${tag}`]);
  assert.equal(otherCustomer.body.pagination.total, 1);

  const guest = await request(app).get('/api/v1/bookings/me');
  assert.equal(guest.status, 401);

  for (const user of users.filter(({ role }) => role !== 'customer')) {
    const forbidden = await request(app)
      .get('/api/v1/bookings/me')
      .set('Authorization', `Bearer ${signTestToken({ userId: user.id, role: user.role })}`);
    assert.equal(forbidden.status, 403, `${user.role} must not access Customer history`);
  }

  const staleToken = await request(app)
    .get('/api/v1/bookings/me')
    .set('Authorization', `Bearer ${signTestToken({ userId: customerB.id, role: 'customer', authVersion: 1 })}`);
  assert.equal(staleToken.status, 401);

  const invalidPagination = await request(app)
    .get('/api/v1/bookings/me?page=0&limit=101')
    .set('Authorization', `Bearer ${customerToken}`);
  assert.equal(invalidPagination.status, 400);
});
