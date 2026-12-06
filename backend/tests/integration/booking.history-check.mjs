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

test('C-08: booking history ownership, manager scope and state read model', async (t) => {
  const tag = randomUUID();
  const created = {
    cinemas: [],
    rooms: [],
    movies: [],
    showtimes: [],
    seats: [],
    showtimeSeats: [],
    users: [],
    bookings: [],
    bookingSeats: [],
    payments: [],
  };

  t.after(async () => {
    const bookingIds = created.bookings.map((row) => row.id);
    const userIds = created.users.map((row) => row.id);
    const showtimeIds = created.showtimes.map((row) => row.id);
    const roomIds = created.rooms.map((row) => row.id);
    const cinemaIds = created.cinemas.map((row) => row.id);
    if (bookingIds.length) {
      await db('tickets').whereIn('booking_id', bookingIds).del();
      const paymentIds = db('payments').whereIn('booking_id', bookingIds).select('id');
      await db('payment_confirmation_outbox').whereIn('payment_id', paymentIds).del();
      await db('payments').whereIn('booking_id', bookingIds).del();
      await db('booking_seats').whereIn('booking_id', bookingIds).del();
      await db('bookings').whereIn('id', bookingIds).del();
    }
    if (showtimeIds.length) {
      await db('showtime_seats').whereIn('showtime_id', showtimeIds).del();
      await db('prices').whereIn('showtime_id', showtimeIds).del();
      await db('showtimes').whereIn('id', showtimeIds).del();
    }
    if (roomIds.length) await db('seats').whereIn('room_id', roomIds).del();
    if (userIds.length) await db('staff_assignments').whereIn('user_id', userIds).del();
    if (userIds.length) await db('users').whereIn('id', userIds).del();
    if (roomIds.length) await db('rooms').whereIn('id', roomIds).del();
    if (created.movies.length) {
      await db('movies').whereIn('id', created.movies.map((row) => row.id)).del();
    }
    if (cinemaIds.length) await db('cinemas').whereIn('id', cinemaIds).del();
    await db.destroy();
  });

  const createBookingFixture = async ({
    customer,
    cinema,
    roomName,
    amountVnd,
    status,
    referenceCode,
    paymentStatus = 'succeeded',
    confirmationStatus = 'completed',
    issueTicket = false,
  }) => {
    const [room] = await db('rooms').insert({
      cinema_id: cinema.id,
      name: `${roomName} ${tag}`,
    }).returning(['id']);
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'A',
      seat_number: 1,
      seat_type: 'standard',
    }).returning(['id']);
    const [movie] = await db('movies').insert({
      title: `C08 movie ${tag}`,
      duration_minutes: 100,
    }).returning(['id']);
    const [showtime] = await db('showtimes').insert({
      movie_id: movie.id,
      room_id: room.id,
      starts_at: new Date(Date.now() + 86400000),
      ends_at: new Date(Date.now() + 90000000),
      status: 'on_sale',
    }).returning(['id']);
    const [showtimeSeat] = await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status: status === 'confirmed' ? 'sold' : 'held',
      hold_expires_at: status === 'confirmed' ? null : new Date(Date.now() + 600000),
    }).returning(['id']);
    const [booking] = await db('bookings').insert({
      user_id: customer.id,
      showtime_id: showtime.id,
      reference_code: referenceCode,
      status,
      total_amount_vnd: amountVnd,
    }).returning(['id', 'reference_code']);
    const [bookingSeat] = await db('booking_seats').insert({
      booking_id: booking.id,
      showtime_seat_id: showtimeSeat.id,
      unit_price_vnd: amountVnd,
    }).returning(['id']);
    const [payment] = await db('payments').insert({
      booking_id: booking.id,
      amount_vnd: amountVnd,
      status: paymentStatus,
      idempotency_key: randomUUID(),
      provider_reference: `C08-${tag}-${randomUUID()}`,
      paid_at: paymentStatus === 'succeeded' ? new Date() : null,
    }).returning(['id']);
    await db('payment_confirmation_outbox').insert({
      payment_id: payment.id,
      event_id: randomUUID(),
      payload: { bookingId: booking.id, paymentId: payment.id },
      status: confirmationStatus,
    });
    if (issueTicket) {
      await db('tickets').insert({
        booking_id: booking.id,
        booking_seat_id: bookingSeat.id,
        qr_token_hash: `c08-${randomUUID()}`,
        status: 'valid',
      });
    }

    created.cinemas.push(cinema);
    created.rooms.push(room);
    created.movies.push(movie);
    created.showtimes.push(showtime);
    created.seats.push(seat);
    created.showtimeSeats.push(showtimeSeat);
    created.bookings.push(booking);
    created.bookingSeats.push(bookingSeat);
    created.payments.push(payment);
    return booking;
  };

  const [cinemaA] = await db('cinemas').insert({
    name: `C08 Cinema A ${tag}`,
    address: 'Synthetic C08 cinema A',
  }).returning(['id']);
  const [cinemaB] = await db('cinemas').insert({
    name: `C08 Cinema B ${tag}`,
    address: 'Synthetic C08 cinema B',
  }).returning(['id']);
  const users = await db('users').insert([
    {
      email: `c08-customer-a-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'customer',
      email_verified: true,
    },
    {
      email: `c08-customer-b-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'customer',
      email_verified: true,
    },
    {
      email: `c08-manager-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'manager',
      email_verified: true,
    },
    {
      email: `c08-admin-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'admin',
      email_verified: true,
    },
  ]).returning(['id', 'role']);
  created.users.push(...users);
  const [customerA, customerB, manager, adminUser] = users;
  await db('staff_assignments').insert({
    user_id: manager.id,
    cinema_id: cinemaA.id,
    role: 'manager',
  });

  const bookingA = await createBookingFixture({
    customer: customerA,
    cinema: cinemaA,
    roomName: 'Room A',
    amountVnd: 180000,
    status: 'pending',
    referenceCode: `BK-C08-A-${tag}`,
    confirmationStatus: 'processing',
  });
  const bookingB = await createBookingFixture({
    customer: customerB,
    cinema: cinemaB,
    roomName: 'Room B',
    amountVnd: 240000,
    status: 'confirmed',
    referenceCode: `BK-C08-B-${tag}`,
    issueTicket: true,
  });
  created.cinemas = created.cinemas.filter(
    (value, index, values) => values.findIndex((item) => item.id === value.id) === index,
  );

  const customerToken = signTestToken({ userId: customerA.id, role: 'customer' });
  const managerToken = signTestToken({ userId: manager.id, role: 'manager', cinemaId: cinemaA.id });
  const customerHistory = await request(app)
    .get('/api/v1/bookings/me?limit=100')
    .set('Authorization', `Bearer ${customerToken}`);
  assert.equal(customerHistory.status, 200);
  assert.equal(customerHistory.body.data.length, 1);
  assert.equal(customerHistory.body.data[0].bookingId, bookingA.id);
  assert.equal(customerHistory.body.data[0].status, 'pending');
  assert.deepEqual(customerHistory.body.data[0].payment, {
    status: 'succeeded',
    confirmationStatus: 'processing',
  });
  assert.equal(customerHistory.body.data[0].customer, undefined);

  const otherBooking = await request(app)
    .get(`/api/v1/bookings/${bookingB.reference_code}`)
    .set('Authorization', `Bearer ${customerToken}`);
  assert.equal(otherBooking.status, 404);
  assert.equal(otherBooking.body.error.code, 'BOOKING_NOT_FOUND');

  const guest = await request(app).get(`/api/v1/bookings/${bookingA.reference_code}`);
  assert.equal(guest.status, 401);

  const scoped = await request(app)
    .get('/api/v1/admin/bookings?sortBy=totalAmountVnd&sortOrder=asc&limit=100')
    .set('Authorization', `Bearer ${managerToken}`);
  assert.equal(scoped.status, 200);
  assert.equal(scoped.body.data.length, 1);
  assert.equal(scoped.body.data[0].bookingId, bookingA.id);
  assert.equal(scoped.body.summary.totalBookings, 1);

  const outOfScope = await request(app)
    .get(`/api/v1/admin/bookings?cinemaId=${cinemaB.id}`)
    .set('Authorization', `Bearer ${managerToken}`);
  assert.equal(outOfScope.status, 403);
  assert.equal(outOfScope.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  const admin = await request(app)
    .get('/api/v1/admin/bookings?sortBy=totalAmountVnd&sortOrder=asc&limit=100')
    .set('Authorization', `Bearer ${signTestToken({ userId: adminUser.id, role: 'admin' })}`);
  assert.equal(admin.status, 200);
  assert.deepEqual(
    admin.body.data.map((booking) => booking.totalAmountVnd),
    [180000, 240000],
  );
  assert.deepEqual(admin.body.data[1].tickets, {
    count: 1,
    byStatus: { valid: 1, used: 0, cancelled: 0 },
  });
  assert.equal(admin.body.data[0].userId, undefined);
  assert.equal(admin.body.data[0].customer.emailMasked, null);

  const invalidSort = await request(app)
    .get('/api/v1/admin/bookings?sortBy=guestEmail')
    .set('Authorization', `Bearer ${signTestToken({ userId: adminUser.id, role: 'admin' })}`);
  assert.equal(invalidSort.status, 400);
  assert.equal(invalidSort.body.error.code, 'VALIDATION_ERROR');
});
