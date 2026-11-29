import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ShowtimeRepository } from '../../src/modules/showtime/showtime.repository.js';
import { issueTicketsForConfirmedBooking } from '../../src/modules/ticket/ticket.service.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const app = createApp({ database: db });
app.locals.jwtSecret = TEST_JWT_SECRET;
const originalBookingSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
process.env.BOOKING_ACCESS_TOKEN_SECRET = 'c04-integration-secret';

async function fixture(seatCount = 3) {
  const tag = randomUUID();
  const [cinema] = await db('cinemas').insert({
    name: `C04 ${tag}`, address: 'Synthetic C04 test',
  }).returning(['id']);
  const [room] = await db('rooms').insert({
    cinema_id: cinema.id, name: `C04 room ${tag}`,
  }).returning(['id']);
  const [movie] = await db('movies').insert({
    title: `C04 movie ${tag}`, duration_minutes: 100,
  }).returning(['id']);
  const [showtime] = await db('showtimes').insert({
    movie_id: movie.id,
    room_id: room.id,
    starts_at: new Date(Date.now() + 86400000),
    ends_at: new Date(Date.now() + 90000000),
    status: 'on_sale',
  }).returning(['id']);
  const seats = [];
  for (let seatNumber = 1; seatNumber <= seatCount; seatNumber += 1) {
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
  return { cinema, room, movie, showtime, seats };
}

async function cleanup(data) {
  if (!data) return;
  const bookingIds = db('bookings')
    .where({ showtime_id: data.showtime.id })
    .select('id');
  await db('booking_items').whereIn('booking_id', bookingIds).del();
  await db('booking_seats').whereIn('booking_id', bookingIds).del();
  await db('bookings').where({ showtime_id: data.showtime.id }).del();
  await db('showtime_seats').where({ showtime_id: data.showtime.id }).del();
  await db('prices').where({ showtime_id: data.showtime.id }).del();
  await db('showtimes').where({ id: data.showtime.id }).del();
  await db('seats').where({ room_id: data.room.id }).del();
  await db('movies').where({ id: data.movie.id }).del();
  await db('rooms').where({ id: data.room.id }).del();
  await db('cinemas').where({ id: data.cinema.id }).del();
}

function hold(showtime, seats, key = randomUUID(), guestEmail = 'c04@example.invalid') {
  return request(app)
    .post('/api/v1/bookings')
    .set('Idempotency-Key', key)
    .send({
      showtimeId: showtime.id,
      seatIds: seats,
      guestInfo: {
        fullName: 'C04 Integration Guest',
        email: guestEmail,
        phone: '0901234567',
      },
    });
}

function guestToken(bookingId, expiresAt, scope = 'payment:process') {
  const raw = `${bookingId}.${expiresAt}.${scope}`;
  const signature = createHmac('sha256', process.env.BOOKING_ACCESS_TOKEN_SECRET)
    .update(raw).digest('base64url');
  return `${raw}.${signature}`;
}

test('C-04: atomic seat hold concurrency and lifecycle on PostgreSQL', async (t) => {
  t.after(async () => {
    if (originalBookingSecret === undefined) delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
    else process.env.BOOKING_ACCESS_TOKEN_SECRET = originalBookingSecret;
    await db.destroy();
  });

  await t.test('only one of two concurrent requests can hold the same seat', async () => {
    const data = await fixture(2);
    try {
      const responses = await Promise.all([
        hold(data.showtime, [data.seats[0]], randomUUID(), 'first@example.invalid'),
        hold(data.showtime, [data.seats[0]], randomUUID(), 'second@example.invalid'),
      ]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
      assert.equal(responses.filter((response) => response.status === 201).length, 1);
      const held = await db('showtime_seats')
        .where({ seat_id: data.seats[0], status: 'held' })
        .count('* as count')
        .first();
      assert.equal(Number(held.count), 1);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('multi-seat hold is all-or-nothing when one seat is sold', async () => {
    const data = await fixture(2);
    try {
      await db('showtime_seats')
        .where({ showtime_id: data.showtime.id, seat_id: data.seats[1] })
        .update({ status: 'sold' });
      const response = await hold(data.showtime, data.seats);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'SEAT_ALREADY_HELD');
      const bookings = await db('bookings')
        .where({ showtime_id: data.showtime.id })
        .count('* as count')
        .first();
      assert.equal(Number(bookings.count), 0);
      assert.equal(
        (await db('showtime_seats')
          .where({ showtime_id: data.showtime.id, seat_id: data.seats[0] })
          .first()).status,
        'available',
      );
    } finally {
      await cleanup(data);
    }
  });

  await t.test('a held seat prevents holding any other seat in the request', async () => {
    const data = await fixture(2);
    try {
      assert.equal((await hold(data.showtime, [data.seats[1]])).status, 201);
      const response = await hold(data.showtime, data.seats);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'SEAT_ALREADY_HELD');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'available');
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 1);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('expired holds are released and rebooking succeeds', async () => {
    const data = await fixture(1);
    try {
      const first = await hold(data.showtime, data.seats);
      assert.equal(first.status, 201);
      await db('showtime_seats')
        .where({ showtime_id: data.showtime.id })
        .update({ hold_expires_at: new Date(Date.now() - 1000) });

      const availability = await request(app)
        .get(`/api/v1/showtimes/${data.showtime.id}/seats`);
      assert.equal(availability.status, 200);
      assert.equal(availability.body.data[0].status, 'available');
      assert.equal((await db('bookings').where({ id: first.body.data.bookingId }).first()).status, 'pending');

      const second = await hold(data.showtime, data.seats);
      assert.equal(second.status, 201);
      assert.notEqual(second.body.data.bookingId, first.body.data.bookingId);
      assert.equal((await db('bookings').where({ id: first.body.data.bookingId }).first()).status, 'expired');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('only the guest capability owner can cancel a hold', async () => {
    const data = await fixture(1);
    try {
      const created = await hold(data.showtime, data.seats);
      const bookingId = created.body.data.bookingId;
      const forbidden = await request(app)
        .delete(`/api/v1/bookings/${bookingId}/hold`);
      assert.equal(forbidden.status, 403);

      const released = await request(app)
        .delete(`/api/v1/bookings/${bookingId}/hold`)
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(released.status, 200);
      assert.equal(released.body.data.status, 'cancelled');
      assert.equal(
        (await db('showtime_seats').where({ showtime_id: data.showtime.id }).first()).status,
        'available',
      );
    } finally {
      await cleanup(data);
    }
  });

  await t.test('rejects invalid guest capabilities and invalid Bearer without guest fallback', async () => {
    const data = await fixture(1);
    try {
      const created = await hold(data.showtime, data.seats);
      assert.equal(created.status, 201);
      assert.equal(created.headers['cache-control'], 'no-store');
      const bookingId = created.body.data.bookingId;
      const url = `/api/v1/bookings/${bookingId}/hold`;
      const future = Math.floor(Date.now() / 1000) + 600;
      const tokens = [
        guestToken(randomUUID(), future),
        `${bookingId}.${future}.payment:process.invalid`,
        guestToken(bookingId, future, 'ticket:lookup'),
        guestToken(bookingId, Math.floor(Date.now() / 1000) - 1),
      ];
      for (const token of tokens) {
        const response = await request(app).delete(url).set('X-Guest-Checkout-Token', token);
        assert.equal(response.status, 403);
        assert.equal(response.headers['cache-control'], 'no-store');
      }
      const invalidBearer = await request(app).delete(url)
        .set('Authorization', 'Bearer invalid')
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(invalidBearer.status, 401);
      assert.equal(invalidBearer.headers['cache-control'], 'no-store');
      for (const authorization of ['Bearer invalid', bearer({ userId: randomUUID(), role: 'staff' })]) {
        const rejected = await request(app).post('/api/v1/bookings')
          .set('Authorization', authorization)
          .set('Idempotency-Key', randomUUID())
          .send({
            showtimeId: data.showtime.id,
            seatIds: data.seats,
            guestInfo: { fullName: 'C04 Guest', email: 'c04@example.invalid', phone: '0901234567' },
          });
        assert.equal(rejected.status, 401);
        assert.equal(rejected.headers['cache-control'], 'no-store');
      }
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('expired release and replay retain pending state until successful rebooking', async () => {
    const data = await fixture(1);
    try {
      const key = randomUUID();
      const created = await hold(data.showtime, data.seats, key);
      assert.equal(created.status, 201);
      const bookingId = created.body.data.bookingId;
      await db('showtime_seats').where({ seat_id: data.seats[0] })
        .update({ hold_expires_at: db.raw("clock_timestamp() - interval '1 second'") });
      const released = await request(app).delete(`/api/v1/bookings/${bookingId}/hold`)
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(released.status, 409);
      assert.equal(released.body.error.code, 'BOOKING_HOLD_EXPIRED');
      const replay = await hold(data.showtime, data.seats, key);
      assert.equal(replay.status, 409);
      assert.equal(replay.body.error.code, 'BOOKING_HOLD_EXPIRED');
      assert.equal((await db('bookings').where({ id: bookingId }).first()).status, 'pending');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
      await assert.rejects(
        () => db.transaction((transaction) => issueTicketsForConfirmedBooking(transaction, bookingId)),
        (error) => error.code === 'BOOKING_NOT_CONFIRMED',
      );
      assert.equal((await hold(data.showtime, data.seats)).status, 201);
      assert.equal((await db('bookings').where({ id: bookingId }).first()).status, 'expired');
      await assert.rejects(
        () => db.transaction((transaction) => issueTicketsForConfirmedBooking(transaction, bookingId)),
        (error) => error.code === 'BOOKING_NOT_CONFIRMED',
      );
      assert.equal(Number((await db('tickets').where({ booking_id: bookingId }).count('* as n').first()).n), 0);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('duplicate requests replay and conflicting requests reject', async () => {
    const data = await fixture(1);
    try {
      const key = randomUUID();
      const first = await hold(data.showtime, data.seats, key);
      const replay = await hold(data.showtime, [...data.seats].reverse(), key.toUpperCase());
      assert.equal(first.status, 201);
      assert.equal(replay.status, 201);
      assert.equal(replay.body.data.bookingId, first.body.data.bookingId);

      const conflict = await hold(
        data.showtime,
        data.seats,
        key,
        'different@example.invalid',
      );
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('concurrent retries with one key return the same booking', async () => {
    const data = await fixture(1);
    try {
      const key = randomUUID();
      const [first, second] = await Promise.all([
        hold(data.showtime, data.seats, key),
        hold(data.showtime, data.seats, key),
      ]);
      assert.equal(first.status, 201);
      assert.equal(second.status, 201);
      assert.equal(first.body.data.bookingId, second.body.data.bookingId);
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 1);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('replay rejects a partially expired multi-seat hold', async () => {
    const data = await fixture(2);
    try {
      const key = randomUUID();
      const first = await hold(data.showtime, data.seats, key);
      assert.equal(first.status, 201);
      await db('showtime_seats').where({ seat_id: data.seats[0] })
        .update({ hold_expires_at: db.raw("clock_timestamp() - interval '1 second'") });
      const replay = await hold(data.showtime, data.seats, key);
      assert.equal(replay.status, 409);
      assert.equal(replay.body.error.code, 'BOOKING_HOLD_EXPIRED');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('replay returns the earliest expiry when active seats have different expiry times', async () => {
    const data = await fixture(2);
    try {
      const key = randomUUID();
      const first = await hold(data.showtime, data.seats, key);
      assert.equal(first.status, 201);
      const [updated] = await db('showtime_seats').where({ seat_id: data.seats[1] })
        .update({ hold_expires_at: db.raw("clock_timestamp() + interval '1 minute'") })
        .returning('hold_expires_at');
      const replay = await hold(data.showtime, data.seats, key);
      assert.equal(replay.status, 201);
      assert.equal(replay.body.data.holdExpiresAt, updated.hold_expires_at.toISOString());
      assert.equal(replay.body.data.bookingId, first.body.data.bookingId);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('expiry cleanup locks booking before its seats', async () => {
    const data = await fixture(1);
    let trx;
    let rebooking;
    try {
      const created = await hold(data.showtime, data.seats);
      assert.equal(created.status, 201);
      await db('showtime_seats').where({ seat_id: data.seats[0] })
        .update({ hold_expires_at: db.raw("clock_timestamp() - interval '1 second'") });

      trx = await db.transaction();
      await trx.raw("SET LOCAL lock_timeout = '3s'");
      await trx('bookings').where({ id: created.body.data.bookingId }).forUpdate().first();
      rebooking = hold(data.showtime, data.seats).then((response) => response);

      let blocked = false;
      for (let attempt = 0; attempt < 50 && !blocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%bookings%'",
        );
        blocked = result.rows.length > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true, 'cleanup should wait for the locked booking');
      await trx('showtime_seats').where({ seat_id: data.seats[0] }).forUpdate().first();
      await trx.commit();
      trx = null;
      assert.equal((await rebooking).status, 201);
    } finally {
      if (trx) await trx.rollback();
      if (rebooking) await rebooking;
      await cleanup(data);
    }
  });

  await t.test('rejects hold unless on sale and before the showtime start', async () => {
    const data = await fixture(1);
    try {
      for (const status of ['draft', 'started', 'completed']) {
        await db('showtimes').where({ id: data.showtime.id }).update({ status });
        const response = await hold(data.showtime, data.seats);
        assert.equal(response.status, 409);
        assert.equal(response.body.error.code, 'SHOWTIME_NOT_OPEN');
      }
      await db('showtimes').where({ id: data.showtime.id }).update({
        status: 'on_sale', starts_at: db.raw('clock_timestamp()'),
      });
      assert.equal((await hold(data.showtime, data.seats)).body.error.code, 'SHOWTIME_NOT_OPEN');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'available');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('rechecks showtime start after waiting for a product lock', async () => {
    const data = await fixture(1);
    let trx;
    let pending;
    let productId;
    try {
      const [product] = await db('products').insert({
        name: `C04 product ${randomUUID()}`, price_vnd: 10000,
      }).returning('id');
      productId = product.id;
      await db('showtimes').where({ id: data.showtime.id }).update({
        starts_at: db.raw("clock_timestamp() + interval '2 seconds'"),
      });
      trx = await db.transaction();
      await trx('products').where({ id: productId }).forUpdate().first();
      pending = request(app).post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos: [{ productId, quantity: 1 }],
          guestInfo: { fullName: 'C04 Guest', email: 'c04@example.invalid', phone: '0901234567' },
        }).then((response) => response);
      let blocked = false;
      for (let attempt = 0; attempt < 30 && !blocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%products%'",
        );
        blocked = result.rows.length > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true, 'booking should wait for the product lock before showtime starts');
      await new Promise((resolve) => setTimeout(resolve, 2100));
      await trx.commit();
      trx = null;
      const response = await pending;
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'SHOWTIME_NOT_OPEN');
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 0);
    } finally {
      if (trx) await trx.rollback();
      if (pending) await pending;
      await cleanup(data);
      if (productId) await db('products').where({ id: productId }).del();
    }
  });

  await t.test('rejects seats from a different room even if linked to the showtime', async () => {
    const data = await fixture(1);
    let otherRoomId;
    let otherSeatId;
    try {
      const [room] = await db('rooms').insert({
        cinema_id: data.cinema.id, name: `other-${randomUUID()}`,
      }).returning('id');
      otherRoomId = room.id;
      const [seat] = await db('seats').insert({
        room_id: otherRoomId, row_label: 'Z', seat_number: 1,
      }).returning('id');
      otherSeatId = seat.id;
      await db('showtime_seats').insert({ showtime_id: data.showtime.id, seat_id: otherSeatId });
      const response = await hold(data.showtime, [data.seats[0], otherSeatId]);
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'SEAT_NOT_FOUND');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'available');
    } finally {
      if (otherSeatId) await db('showtime_seats').where({ seat_id: otherSeatId }).del();
      if (otherSeatId) await db('seats').where({ id: otherSeatId }).del();
      if (otherRoomId) await db('rooms').where({ id: otherRoomId }).del();
      await cleanup(data);
    }
  });

  await t.test('only the customer who owns a booking may release it', async () => {
    const data = await fixture(1);
    const userIds = [randomUUID(), randomUUID()];
    try {
      await db('users').insert(userIds.map((id) => ({
        id, email: `${id}@example.invalid`, password_hash: 'test-only', email_verified: true,
      })));
      const created = await request(app).post('/api/v1/bookings')
        .set('Authorization', bearer({ userId: userIds[0], role: 'customer' }))
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);
      assert.equal(created.headers['cache-control'], 'no-store');
      const url = `/api/v1/bookings/${created.body.data.bookingId}/hold`;
      const forbidden = await request(app).delete(url)
        .set('Authorization', bearer({ userId: userIds[1], role: 'customer' }));
      assert.equal(forbidden.status, 403);
      const guest = await request(app).delete(url).set(
        'X-Guest-Checkout-Token',
        guestToken(created.body.data.bookingId, Math.floor(Date.now() / 1000) + 600),
      );
      assert.equal(guest.status, 403);
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
      const released = await request(app).delete(url)
        .set('Authorization', bearer({ userId: userIds[0], role: 'customer' }));
      assert.equal(released.status, 200);
      assert.equal(released.body.data.status, 'cancelled');
    } finally {
      await cleanup(data);
      await db('users').whereIn('id', userIds).del();
    }
  });

  await t.test('rejects missing, changed-role and unverified customer accounts', async () => {
    const data = await fixture(1);
    const userIds = [randomUUID(), randomUUID(), randomUUID()];
    try {
      await db('users').insert([
        {
          id: userIds[0],
          email: `${userIds[0]}@example.invalid`,
          password_hash: 'test-only',
          role: 'staff',
          email_verified: true,
        },
        {
          id: userIds[1],
          email: `${userIds[1]}@example.invalid`,
          password_hash: 'test-only',
          role: 'customer',
          email_verified: false,
        },
      ]);
      const tokenCases = [
        bearer({ userId: userIds[0], role: 'customer' }),
        bearer({ userId: userIds[1], role: 'customer' }),
        bearer({ userId: userIds[2], role: 'customer' }),
      ];
      for (const authorization of tokenCases) {
        const response = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', authorization)
          .set('Idempotency-Key', randomUUID())
          .send({ showtimeId: data.showtime.id, seatIds: data.seats });
        assert.equal(response.status, 401);
        assert.equal(response.body.error.code, 'UNAUTHORIZED');
        assert.equal(response.headers['cache-control'], 'no-store');
      }
      assert.equal(
        Number((await db('bookings')
          .where({ showtime_id: data.showtime.id })
          .count('* as count')
          .first()).count),
        0,
      );
    } finally {
      await cleanup(data);
      await db('users').whereIn('id', userIds).del();
    }
  });

  await t.test('revokes customer authorization after the stored role changes', async () => {
    const data = await fixture(1);
    const userId = randomUUID();
    try {
      await db('users').insert({
        id: userId,
        email: `${userId}@example.invalid`,
        password_hash: 'test-only',
        role: 'customer',
        email_verified: true,
      });
      const authorization = bearer({ userId, role: 'customer' });
      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', authorization)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);

      await db('users').where({ id: userId }).update({ role: 'staff' });
      const release = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('Authorization', authorization);
      assert.equal(release.status, 401);
      assert.equal(release.body.error.code, 'UNAUTHORIZED');
      assert.equal(release.headers['cache-control'], 'no-store');
      assert.equal(
        (await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status,
        'held',
      );
    } finally {
      await cleanup(data);
      await db('users').where({ id: userId }).del();
    }
  });

  await t.test('revokes a session-bound customer token after logout', async () => {
    const data = await fixture(1);
    const userId = randomUUID();
    const sessionId = randomUUID();
    try {
      await db('users').insert({
        id: userId,
        email: `${userId}@example.invalid`,
        password_hash: 'test-only',
        role: 'customer',
        email_verified: true,
      });
      await db('refresh_sessions').insert({
        id: sessionId,
        user_id: userId,
        token_hash: `c04-${sessionId}`,
        expires_at: new Date(Date.now() + 3600000),
      });
      const authorization = bearer({ userId, role: 'customer', sessionId });
      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', authorization)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);

      await db('refresh_sessions')
        .where({ id: sessionId })
        .update({ revoked_at: new Date() });
      const release = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('Authorization', authorization);
      assert.equal(release.status, 401);
      assert.equal(release.body.error.code, 'UNAUTHORIZED');
      assert.equal(release.headers['cache-control'], 'no-store');
      assert.equal(
        (await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status,
        'held',
      );
    } finally {
      await cleanup(data);
      await db('refresh_sessions').where({ id: sessionId }).del();
      await db('users').where({ id: userId }).del();
    }
  });

  await t.test('returns authorization unavailable when live user lookup fails', async () => {
    const brokenDb = (table) => {
      assert.equal(table, 'users');
      return {
        where() { return this; },
        async first() { throw new Error('simulated database failure'); },
      };
    };
    const brokenApp = createApp({ database: brokenDb });
    brokenApp.locals.jwtSecret = TEST_JWT_SECRET;
    const response = await request(brokenApp)
      .post('/api/v1/bookings')
      .set('Authorization', bearer({
        userId: '99999999-9999-4999-8999-999999999999',
        role: 'customer',
      }))
      .set('Idempotency-Key', randomUUID())
      .send({
        showtimeId: randomUUID(),
        seatIds: [randomUUID()],
      });
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'AUTHORIZATION_UNAVAILABLE');
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  await t.test('locks price snapshots against the actual concurrent price update path', async () => {
    const data = await fixture(1);
    let trx;
    let pending;
    let priceUpdate;
    let productId;
    try {
      const price = await db('prices').where({ showtime_id: data.showtime.id }).first();
      const [product] = await db('products').insert({
        name: `C04 price race ${randomUUID()}`, price_vnd: 10000,
      }).returning('id');
      productId = product.id;
      trx = await db.transaction();
      await trx('products').where({ id: productId }).forUpdate().first();
      pending = request(app).post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos: [{ productId, quantity: 1 }],
          guestInfo: { fullName: 'C04 Guest', email: 'c04@example.invalid', phone: '0901234567' },
        }).then((response) => response);
      let blocked = false;
      for (let attempt = 0; attempt < 50 && !blocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%products%'",
        );
        blocked = result.rows.length > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true, 'booking should hold the price lock while waiting for product');
      priceUpdate = new ShowtimeRepository(db).updatePrice(price.id, 100000);
      let updateBlocked = false;
      for (let attempt = 0; attempt < 50 && !updateBlocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%update%prices%'",
        );
        updateBlocked = result.rows.length > 0;
        if (!updateBlocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(updateBlocked, true, 'price update should wait for the booking snapshot');
      await trx.commit();
      trx = null;
      const created = await pending;
      assert.equal(created.status, 201);
      assert.equal(created.body.data.totalAmountVnd, 95000);
      const snapshot = await db('booking_seats').where({ booking_id: created.body.data.bookingId }).first();
      assert.equal(snapshot.unit_price_vnd, 85000);
      await priceUpdate;
      assert.equal((await db('prices').where({ id: price.id }).first()).amount_vnd, 100000);
      assert.equal((await request(app).delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken)).status, 200);

      trx = await db.transaction();
      await trx('prices').where({ id: price.id }).update({ amount_vnd: 110000 });
      pending = hold(data.showtime, data.seats).then((response) => response);
      let bookingBlocked = false;
      for (let attempt = 0; attempt < 50 && !bookingBlocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%select%prices%'",
        );
        bookingBlocked = result.rows.length > 0;
        if (!bookingBlocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(bookingBlocked, true, 'booking should wait for an in-progress price update');
      await trx.commit();
      trx = null;
      const afterUpdate = await pending;
      assert.equal(afterUpdate.status, 201);
      assert.equal(afterUpdate.body.data.totalAmountVnd, 110000);
    } finally {
      if (trx) await trx.rollback();
      if (pending) await pending;
      if (priceUpdate) await priceUpdate;
      await cleanup(data);
      if (productId) await db('products').where({ id: productId }).del();
    }
  });

  await t.test('rejects duplicate combos, invalid prices and totals outside PostgreSQL integer range', async () => {
    const data = await fixture(1);
    let productId;
    try {
      const [product] = await db('products').insert({
        name: `C04 invalid amount ${randomUUID()}`, price_vnd: 1,
      }).returning('id');
      productId = product.id;
      const send = (combos) => request(app).post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos,
          guestInfo: { fullName: 'C04 Guest', email: 'c04@example.invalid', phone: '0901234567' },
        });
      const duplicate = await send([
        { productId, quantity: 1 }, { productId: productId.toUpperCase(), quantity: 1 },
      ]);
      assert.equal(duplicate.status, 400);
      assert.equal(duplicate.body.error.code, 'VALIDATION_ERROR');
      await db('prices').where({ showtime_id: data.showtime.id }).update({ amount_vnd: -1 });
      const negativeSeat = await send([]);
      assert.equal(negativeSeat.status, 409);
      assert.equal(negativeSeat.body.error.code, 'PRICE_INVALID');
      await db('prices').where({ showtime_id: data.showtime.id }).update({ amount_vnd: 85000 });
      await db('products').where({ id: productId }).update({ price_vnd: -1 });
      const negativeProduct = await send([{ productId, quantity: 1 }]);
      assert.equal(negativeProduct.status, 409);
      assert.equal(negativeProduct.body.error.code, 'PRICE_INVALID');
      await db('products').where({ id: productId }).update({ price_vnd: 2147483647 });
      const overflow = await send([{ productId, quantity: 1 }]);
      assert.equal(overflow.status, 409);
      assert.equal(overflow.body.error.code, 'BOOKING_AMOUNT_OUT_OF_RANGE');
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 0);
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'available');
    } finally {
      await cleanup(data);
      if (productId) await db('products').where({ id: productId }).del();
    }
  });

  await t.test('validation failure rolls back the entire transaction', async () => {
    const data = await fixture(2);
    try {
      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos: [{ productId: randomUUID(), quantity: 1 }],
          guestInfo: {
            fullName: 'Rollback Guest',
            email: 'rollback@example.invalid',
            phone: '0901234567',
          },
        });
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'PRODUCT_NOT_FOUND');
      const bookings = await db('bookings')
        .where({ showtime_id: data.showtime.id })
        .count('* as count')
        .first();
      assert.equal(Number(bookings.count), 0);
      const available = await db('showtime_seats')
        .where({ showtime_id: data.showtime.id, status: 'available' })
        .count('* as count')
        .first();
      assert.equal(Number(available.count), 2);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('failure after writing the booking and holds rolls back all writes', async () => {
    const data = await fixture(2);
    const secret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
    try {
      delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
      const response = await hold(data.showtime, data.seats);
      assert.equal(response.status, 503);
      assert.equal(response.body.error.code, 'BOOKING_ACCESS_UNAVAILABLE');
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 0);
      assert.equal(Number((await db('showtime_seats')
        .where({ showtime_id: data.showtime.id, status: 'available' }).count('* as n').first()).n), 2);
    } finally {
      process.env.BOOKING_ACCESS_TOKEN_SECRET = secret;
      await cleanup(data);
    }
  });
});
