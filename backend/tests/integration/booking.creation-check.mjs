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
const originalBookingSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
process.env.BOOKING_ACCESS_TOKEN_SECRET = 'c05-integration-secret';

test('C-05: product catalog, guest/customer booking and server-calculated snapshots', async (t) => {
  const tag = randomUUID();
  let cinema;
  let room;
  let movie;
  let showtime;
  let product;
  let customer;

  t.after(async () => {
    if (showtime) {
      const bookingIds = db('bookings').where({ showtime_id: showtime.id }).select('id');
      await db('booking_items').whereIn('booking_id', bookingIds).del();
      await db('booking_seats').whereIn('booking_id', bookingIds).del();
      await db('bookings').where({ showtime_id: showtime.id }).del();
      await db('showtime_seats').where({ showtime_id: showtime.id }).del();
      await db('prices').where({ showtime_id: showtime.id }).del();
      await db('showtimes').where({ id: showtime.id }).del();
    }
    if (product) await db('products').where({ id: product.id }).del();
    if (room) await db('seats').where({ room_id: room.id }).del();
    if (movie) await db('movies').where({ id: movie.id }).del();
    if (room) await db('rooms').where({ id: room.id }).del();
    if (cinema) await db('cinemas').where({ id: cinema.id }).del();
    if (customer) await db('users').where({ id: customer.id }).del();
    if (originalBookingSecret === undefined) delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
    else process.env.BOOKING_ACCESS_TOKEN_SECRET = originalBookingSecret;
    await db.destroy();
  });

  [cinema] = await db('cinemas').insert({
    name: `C05 ${tag}`,
    address: 'Synthetic C05 test',
  }).returning(['id']);
  [room] = await db('rooms').insert({
    cinema_id: cinema.id,
    name: `C05 room ${tag}`,
  }).returning(['id']);
  [movie] = await db('movies').insert({
    title: `C05 movie ${tag}`,
    duration_minutes: 100,
  }).returning(['id']);
  [showtime] = await db('showtimes').insert({
    movie_id: movie.id,
    room_id: room.id,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning(['id']);
  [customer] = await db('users').insert({
    email: `c05-${tag}@example.invalid`,
    password_hash: 'integration-test-only',
    role: 'customer',
    email_verified: true,
  }).returning(['id']);

  const seats = [];
  for (let seatNumber = 1; seatNumber <= 2; seatNumber += 1) {
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'A',
      seat_number: seatNumber,
      seat_type: 'standard',
    }).returning(['id']);
    await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status: 'available',
    });
    seats.push(seat.id);
  }
  await db('prices').insert({
    showtime_id: showtime.id,
    seat_type: 'standard',
    amount_vnd: 85000,
  });
  [product] = await db('products').insert({
    name: `C05 combo ${tag}`,
    price_vnd: 49000,
  }).returning(['id']);

  const catalog = await request(app).get('/api/v1/products');
  assert.equal(catalog.status, 200);
  assert.deepEqual(
    catalog.body.data.find((item) => item.productId === product.id),
    {
      productId: product.id,
      name: `C05 combo ${tag}`,
      priceVnd: 49000,
      imageUrl: null,
    },
  );

  const forged = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({
      showtimeId: showtime.id,
      seatIds: [seats[0]],
      totalAmountVnd: 1,
      guestInfo: {
        fullName: 'C05 Guest',
        email: 'c05-guest@example.invalid',
        phone: '0901234567',
      },
    });
  assert.equal(forged.status, 400);
  assert.equal(forged.body.error.code, 'VALIDATION_ERROR');

  const guest = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({
      showtimeId: showtime.id,
      seatIds: [seats[0]],
      combos: [{ productId: product.id, quantity: 2 }],
      guestInfo: {
        fullName: 'C05 Guest',
        email: 'c05-guest@example.invalid',
        phone: '0901234567',
      },
    });
  assert.equal(guest.status, 201);
  assert.equal(guest.body.data.totalAmountVnd, 183000);
  assert.equal(guest.body.data.seatCount, 1);
  assert.equal(typeof guest.body.data.guestCheckoutToken, 'string');

  const guestBooking = await db('bookings')
    .where({ id: guest.body.data.bookingId })
    .first();
  assert.equal(guestBooking.user_id, null);
  assert.equal(guestBooking.guest_email, 'c05-guest@example.invalid');
  assert.equal(guestBooking.total_amount_vnd, 183000);
  assert.match(guestBooking.reference_code, /^BK-[0-9A-F-]{36}$/);

  const guestSeat = await db('booking_seats')
    .where({ booking_id: guestBooking.id })
    .first();
  assert.equal(guestSeat.unit_price_vnd, 85000);
  const guestItem = await db('booking_items')
    .where({ booking_id: guestBooking.id })
    .first();
  assert.equal(guestItem.product_id, product.id);
  assert.equal(guestItem.quantity, 2);
  assert.equal(guestItem.unit_price_vnd, 49000);

  const customerBookingResponse = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', randomUUID())
    .set('Authorization', `Bearer ${signTestToken({
      userId: customer.id,
      role: 'customer',
    })}`)
    .send({
      showtimeId: showtime.id,
      seatIds: [seats[1]],
    });
  assert.equal(customerBookingResponse.status, 201);
  assert.equal(customerBookingResponse.body.data.totalAmountVnd, 85000);
  assert.equal(customerBookingResponse.body.data.guestCheckoutToken, null);
  assert.notEqual(
    customerBookingResponse.body.data.referenceCode,
    guest.body.data.referenceCode,
  );

  const storedCustomerBooking = await db('bookings')
    .where({ id: customerBookingResponse.body.data.bookingId })
    .first();
  assert.equal(storedCustomerBooking.user_id, customer.id);
  assert.equal(storedCustomerBooking.guest_email, null);
  assert.equal(storedCustomerBooking.guest_full_name, null);
  assert.equal(storedCustomerBooking.guest_phone, null);
});
