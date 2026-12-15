import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import { createApp } from '../../src/app.js';
import { signTestToken, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const require = createRequire(import.meta.url);
const productPriceMigration = require(
  '../../db/migrations/20261203000100_product_price_check.cjs',
);
const rollbackSentinel = new Error('C05_MIGRATION_ROLLBACK');
const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
const originalBookingSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
process.env.BOOKING_ACCESS_TOKEN_SECRET = 'c05-integration-secret-at-least-32-bytes';

test('C-05: product catalog, guest/customer booking and server-calculated snapshots', async (t) => {
  const tag = randomUUID();
  let cinema;
  let room;
  let movie;
  let showtime;
  let product;
  let customer;
  const coupleSeats = [];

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

  await t.test('product price migration accepts existing valid data and blocks negative prices', async () => {
    const schema = `c05_price_${randomUUID().replaceAll('-', '')}`;
    try {
      await db.transaction(async (trx) => {
        await trx.raw('CREATE SCHEMA ??', [schema]);
        await trx.raw('SET LOCAL search_path TO ??', [schema]);
        await trx.schema.createTable('products', (table) => {
          table.uuid('id').primary();
          table.string('name', 255).notNullable();
          table.integer('price_vnd').notNullable();
        });
        const existingId = randomUUID();
        await trx('products').insert({
          id: existingId,
          name: 'Existing valid product',
          price_vnd: 49000,
        });

        await productPriceMigration.up(trx);
        assert.equal(
          (await trx('products').where({ id: existingId }).first()).price_vnd,
          49000,
        );
        await assert.rejects(
          () => trx.transaction((savepoint) => savepoint('products')
            .where({ id: existingId })
            .update({ price_vnd: -1 })),
          (error) => error.code === '23514',
        );
        await productPriceMigration.down(trx);
        await trx('products').insert({
          id: randomUUID(),
          name: 'Legacy invalid product',
          price_vnd: -1,
        });
        await assert.rejects(
          () => productPriceMigration.up(trx),
          /manual remediation of negative products\.price_vnd/,
        );
        throw rollbackSentinel;
      });
    } catch (error) {
      if (error !== rollbackSentinel) throw error;
    }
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
  for (let seatNumber = 1; seatNumber <= 4; seatNumber += 1) {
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
  for (let seatNumber = 5; seatNumber <= 6; seatNumber += 1) {
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'C',
      seat_number: seatNumber,
      seat_type: 'couple',
    }).returning(['id']);
    await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status: 'available',
    });
    coupleSeats.push(seat.id);
  }
  await db('seats').where({ id: coupleSeats[0] }).update({ couple_pair_id: coupleSeats[1] });
  await db('seats').where({ id: coupleSeats[1] }).update({ couple_pair_id: coupleSeats[0] });
  await db('prices').insert([
    {
      showtime_id: showtime.id,
      seat_type: 'standard',
      amount_vnd: 85000,
    },
    {
      showtime_id: showtime.id,
      seat_type: 'couple',
      amount_vnd: 130000,
    },
  ]);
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
      description: null,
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

  const guestPayload = {
    showtimeId: showtime.id,
    seatIds: [seats[0]],
    combos: [{ productId: product.id, quantity: 2 }],
    guestInfo: {
      fullName: 'C05 Guest',
      email: 'c05-guest@example.invalid',
      phone: '0901234567',
    },
  };
  const attempt = (payload) => request(app).post('/api/v1/bookings')
    .set('Idempotency-Key', randomUUID())
    .send(payload);

  const missingShowtime = await attempt({
    ...guestPayload,
    showtimeId: randomUUID(),
  });
  assertHttpResponse('/api/v1/bookings','post',404,missingShowtime);
  assert.equal(missingShowtime.body.error.code, 'SHOWTIME_NOT_FOUND');

  const missingSeat = await attempt({
    ...guestPayload,
    seatIds: [randomUUID()],
  });
  assert.equal(missingSeat.status, 404);
  assert.equal(missingSeat.body.error.code, 'SEAT_NOT_FOUND');

  await db('showtimes').where({ id: showtime.id }).update({ status: 'draft' });
  const closedShowtime = await attempt(guestPayload);
  assert.equal(closedShowtime.status, 409);
  assert.equal(closedShowtime.body.error.code, 'SHOWTIME_NOT_OPEN');
  await db('showtimes').where({ id: showtime.id }).update({ status: 'on_sale' });

  const singleCoupleSeat = await attempt({
    ...guestPayload,
    seatIds: [coupleSeats[0]],
    combos: [],
  });
  assert.equal(singleCoupleSeat.status, 400);
  assert.equal(singleCoupleSeat.body.error.code, 'VALIDATION_ERROR');

  const couplePair = await attempt({
    ...guestPayload,
    seatIds: coupleSeats,
    combos: [],
    guestInfo: {
      ...guestPayload.guestInfo,
      email: 'c05-couple@example.invalid',
    },
  });
  assert.equal(couplePair.status, 201);
  assert.equal(couplePair.body.data.totalAmountVnd, 260000);
  const couplePriceSnapshots = await db('booking_seats')
    .where({ booking_id: couplePair.body.data.bookingId })
    .orderBy('id')
    .select('unit_price_vnd');
  assert.deepEqual(
    couplePriceSnapshots.map((row) => row.unit_price_vnd),
    [130000, 130000],
  );

  const forgedPrice = await attempt({
    ...guestPayload,
    combos: [{ productId: product.id, quantity: 2, unitPriceVnd: 1 }],
  });
  assert.equal(forgedPrice.status, 400);
  const missingProduct = await attempt({
    ...guestPayload,
    combos: [{ productId: randomUUID(), quantity: 1 }],
  });
  assert.equal(missingProduct.status, 404);
  assert.equal(missingProduct.body.error.code, 'PRODUCT_NOT_FOUND');
  await assert.rejects(
    () => db('products').where({ id: product.id }).update({ price_vnd: -1 }),
    (error) => error.code === '23514',
  );
  await db('prices').where({ showtime_id: showtime.id }).update({ amount_vnd: -1 });
  const invalidSeatPrice = await attempt(guestPayload);
  assert.equal(invalidSeatPrice.status, 409);
  assert.equal(invalidSeatPrice.body.error.code, 'PRICE_INVALID');
  await db('prices').where({ showtime_id: showtime.id }).update({ amount_vnd: 2147483647 });
  const excessiveTotal = await attempt(guestPayload);
  assert.equal(excessiveTotal.status, 409);
  assert.equal(excessiveTotal.body.error.code, 'BOOKING_AMOUNT_OUT_OF_RANGE');
  await db('prices').where({ showtime_id: showtime.id }).del();
  const missingPrice = await attempt(guestPayload);
  assert.equal(missingPrice.status, 409);
  assert.equal(missingPrice.body.error.code, 'SEAT_PRICE_NOT_CONFIGURED');
  const targetShowtimeSeat = await db('showtime_seats')
    .where({ showtime_id: showtime.id, seat_id: seats[0] })
    .first('id');
  assert.equal(
    Number((await db('booking_seats')
      .where({ showtime_seat_id: targetShowtimeSeat.id })
      .count('* as n')
      .first()).n),
    0,
  );
  assert.equal((await db('showtime_seats').where({ seat_id: seats[0] }).first()).status, 'available');
  await db('prices').insert({ showtime_id: showtime.id, seat_type: 'standard', amount_vnd: 85000 });

  const guestIdempotencyKey = randomUUID();
  const guest = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', guestIdempotencyKey)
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
  assertHttpResponse('/api/v1/bookings','post',201,guest);
  assert.equal(guest.body.data.totalAmountVnd, 183000);
  assert.equal(guest.body.data.seatCount, 1);
  assert.equal(typeof guest.body.data.guestCheckoutToken, 'string');

  const guestBooking = await db('bookings')
    .where({ id: guest.body.data.bookingId })
    .first();
  assert.equal(guestBooking.user_id, null);
  assert.equal(guestBooking.guest_email, 'c05-guest@example.invalid');
  assert.equal(guestBooking.guest_full_name, 'C05 Guest');
  assert.equal(guestBooking.guest_phone, '0901234567');
  assert.equal(guestBooking.total_amount_vnd, 183000);
  assert.match(guestBooking.reference_code, /^BK-[0-9A-F-]{36}$/);

  await db('showtimes').where({ id: showtime.id }).update({ status: 'draft' });
  const replay = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', guestIdempotencyKey.toUpperCase())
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
  assert.equal(replay.status, 409);
  assert.equal(replay.body.error.code, 'SHOWTIME_NOT_OPEN');

  const replayConflict = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', guestIdempotencyKey)
    .send({
      showtimeId: showtime.id,
      seatIds: [seats[1]],
      guestInfo: {
        fullName: 'C05 Other Guest',
        email: 'c05-other@example.invalid',
        phone: '0901234567',
      },
    });
  assertHttpResponse('/api/v1/bookings','post',409,replayConflict);
  assert.equal(replayConflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
  await db('showtimes').where({ id: showtime.id }).update({ status: 'on_sale' });

  const replayAfterReopen = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', guestIdempotencyKey)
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
  assert.equal(replayAfterReopen.status, 201);
  assert.equal(replayAfterReopen.body.data.bookingId, guestBooking.id);

  const boundaryReplayKey = randomUUID();
  const boundaryReplayPayload = {
    showtimeId: showtime.id,
    seatIds: [seats[3]],
    guestInfo: {
      fullName: 'C05 Boundary Guest',
      email: 'c05-boundary@example.invalid',
      phone: '0901234567',
    },
  };
  const boundaryBooking = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', boundaryReplayKey)
    .send(boundaryReplayPayload);
  assert.equal(boundaryBooking.status, 201);
  await db('showtime_seats')
    .where({ held_by_booking_id: boundaryBooking.body.data.bookingId })
    .update({
      hold_expires_at: db.raw(
        "clock_timestamp() - interval '1 millisecond'",
      ),
    });
  const boundaryReplay = await request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', boundaryReplayKey)
    .send(boundaryReplayPayload);
  assert.equal(boundaryReplay.status, 409);
  assert.equal(boundaryReplay.body.error.code, 'BOOKING_HOLD_EXPIRED');

  const guestSeat = await db('booking_seats')
    .where({ booking_id: guestBooking.id })
    .first();
  assert.equal(guestSeat.showtime_seat_id,
    (await db('showtime_seats').where({ showtime_id: showtime.id, seat_id: seats[0] }).first()).id);
  assert.equal(guestSeat.unit_price_vnd, 85000);
  const guestItem = await db('booking_items')
    .where({ booking_id: guestBooking.id })
    .first();
  assert.equal(guestItem.product_id, product.id);
  assert.equal(guestItem.quantity, 2);
  assert.equal(guestItem.unit_price_vnd, 49000);

  await db('prices').where({ showtime_id: showtime.id }).update({ amount_vnd: 105000 });
  await db('products').where({ id: product.id }).update({ price_vnd: 59000 });
  assert.equal((await db('booking_seats').where({ id: guestSeat.id }).first()).unit_price_vnd, 85000);
  assert.equal((await db('booking_items').where({ id: guestItem.id }).first()).unit_price_vnd, 49000);
  assert.equal((await db('bookings').where({ id: guestBooking.id }).first()).total_amount_vnd, 183000);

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
      combos: [{ productId: product.id.toUpperCase(), quantity: 2 }],
    });
  assertHttpResponse('/api/v1/bookings','post',201,customerBookingResponse);
  assert.equal(customerBookingResponse.body.data.totalAmountVnd, 223000);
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
  const customerItem = await db('booking_items')
    .where({ booking_id: storedCustomerBooking.id }).first();
  const customerSeat = await db('booking_seats')
    .where({ booking_id: storedCustomerBooking.id }).first();
  assert.equal(customerSeat.showtime_seat_id,
    (await db('showtime_seats').where({ showtime_id: showtime.id, seat_id: seats[1] }).first()).id);
  assert.equal(customerSeat.unit_price_vnd, 105000);
  assert.equal(customerItem.product_id, product.id);
  assert.equal(customerItem.quantity, 2);
  assert.equal(customerItem.unit_price_vnd, 59000);

  await db('prices').where({ showtime_id: showtime.id }).update({ amount_vnd: 2147483647 });
  await db('products').where({ id: product.id }).update({ price_vnd: 0 });
  const maxTotal = await attempt({ ...guestPayload, seatIds: [seats[2]] });
  assert.equal(maxTotal.status, 201);
  assert.equal(maxTotal.body.data.totalAmountVnd, 2147483647);
  const freeItem = await db('booking_items').where({ booking_id: maxTotal.body.data.bookingId }).first();
  assert.equal(freeItem.unit_price_vnd, 0);
});
