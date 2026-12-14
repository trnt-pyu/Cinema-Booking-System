import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { issueTicketsForConfirmedBooking } from '../../src/modules/ticket/ticket.service.js';
import { bearer, signTestToken, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const originalBookingSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
process.env.BOOKING_ACCESS_TOKEN_SECRET = 'c04-integration-secret-at-least-32-bytes';
let app;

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

async function coupleFixture() {
  const data = await fixture(0);
  const [firstSeat] = await db('seats').insert({
    room_id: data.room.id,
    row_label: 'C',
    seat_number: 1,
    seat_type: 'couple',
  }).returning(['id']);
  const [secondSeat] = await db('seats').insert({
    room_id: data.room.id,
    row_label: 'C',
    seat_number: 2,
    seat_type: 'couple',
    couple_pair_id: firstSeat.id,
  }).returning(['id']);
  await db('seats').where({ id: firstSeat.id }).update({ couple_pair_id: secondSeat.id });
  data.seats = [firstSeat.id, secondSeat.id];
  await db('showtime_seats').insert(data.seats.map((seatId) => ({
    showtime_id: data.showtime.id,
    seat_id: seatId,
    status: 'available',
  })));
  await db('prices').insert({
    showtime_id: data.showtime.id,
    seat_type: 'couple',
    amount_vnd: 120000,
  });
  return data;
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

function bearerWithAuthVersion(userId, authVersion) {
  const [header, payload] = signTestToken({ userId, role: 'customer' }).split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  claims.authVersion = authVersion;
  const versionedPayload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', TEST_JWT_SECRET)
    .update(`${header}.${versionedPayload}`)
    .digest('base64url');
  return `Bearer ${header}.${versionedPayload}.${signature}`;
}

test('C-04: atomic seat hold concurrency and lifecycle on PostgreSQL', async (t) => {
  t.beforeEach(() => {
    app = createApp({ database: db });
    app.locals.jwtSecret = TEST_JWT_SECRET;
  });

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

  await t.test('C09: multi-seat hold is bounded to ten minutes and replay does not renew expiry', async () => {
    const data = await fixture(2);
    try {
      const key = randomUUID();
      const { now: before } = await db.select(db.raw('clock_timestamp() as now')).first();
      const first = await hold(data.showtime, data.seats, key);
      const { now: after } = await db.select(db.raw('clock_timestamp() as now')).first();
      assert.equal(first.status, 201);
      const initial = first.body.data;
      assert.equal(initial.status, 'pending');
      assert.equal(initial.seatCount, 2);
      assert.equal(initial.holdRemainingSeconds, 600);
      const expiresAt = new Date(initial.holdExpiresAt).getTime();
      assert.ok(Number.isFinite(expiresAt));
      assert.ok(expiresAt >= new Date(before).getTime() + 600000);
      assert.ok(expiresAt <= new Date(after).getTime() + 600000);

      // Simulate elapsed time using the persisted expiry, not a sleep or client clock.
      const shortenedExpiry = new Date(expiresAt - 30000);
      await db('showtime_seats').where({ showtime_id: data.showtime.id })
        .update({ hold_expires_at: shortenedExpiry });

      const replay = await hold(data.showtime, [...data.seats].reverse(), key.toUpperCase());
      assert.equal(replay.status, 201);
      assert.equal(replay.body.data.bookingId, initial.bookingId);
      assert.equal(replay.body.data.referenceCode, initial.referenceCode);
      assert.equal(replay.body.data.holdExpiresAt, shortenedExpiry.toISOString());
      assert.ok(replay.body.data.holdRemainingSeconds > 0);
      assert.ok(replay.body.data.holdRemainingSeconds <= 570);
      const seats = await db('showtime_seats')
        .where({ showtime_id: data.showtime.id })
        .select('status', 'held_by_booking_id', 'hold_expires_at');
      assert.equal(seats.length, 2);
      for (const seat of seats) {
        assert.equal(seat.status, 'held');
        assert.equal(seat.held_by_booking_id, initial.bookingId);
        assert.equal(new Date(seat.hold_expires_at).getTime(), shortenedExpiry.getTime());
      }
      const bookingCount = await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first();
      const seatCount = await db('booking_seats').where({ booking_id: initial.bookingId }).count('* as n').first();
      assert.equal(Number(bookingCount.n), 1);
      assert.equal(Number(seatCount.n), 2);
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

  await t.test('couple seats must be held atomically as a valid pair', async () => {
    for (const blockedStatus of ['held', 'sold']) {
      const data = await coupleFixture();
      try {
        const incomplete = await hold(data.showtime, [data.seats[0]]);
        assert.equal(incomplete.status, 400);
        assert.equal(incomplete.body.error.code, 'VALIDATION_ERROR');
        assert.equal(
          Number((await db('showtime_seats')
            .where({ showtime_id: data.showtime.id, status: 'held' })
            .count('* as count')
            .first()).count),
          0,
        );

        await db('showtime_seats')
          .where({ showtime_id: data.showtime.id, seat_id: data.seats[1] })
          .update({ status: blockedStatus });
        const blocked = await hold(data.showtime, data.seats);
        assert.equal(blocked.status, 409);
        assert.equal(blocked.body.error.code, 'SEAT_ALREADY_HELD');
        assert.equal(
          (await db('showtime_seats')
            .where({ showtime_id: data.showtime.id, seat_id: data.seats[0] })
            .first()).status,
          'available',
        );

        await db('showtime_seats')
          .where({ showtime_id: data.showtime.id, seat_id: data.seats[1] })
          .update({ status: 'available' });
        const complete = await hold(data.showtime, data.seats);
        assert.equal(complete.status, 201);
        assert.equal(complete.body.data.totalAmountVnd, 240000);
        assert.equal(
          Number((await db('showtime_seats')
            .where({ showtime_id: data.showtime.id, status: 'held' })
            .count('* as count')
            .first()).count),
          2,
        );
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('returns explicit booking errors for showtime, room and price boundaries', async () => {
    const data = await fixture(1);
    let foreignRoom = null;
    let foreignSeat = null;
    try {
      const missingShowtime = await hold({ id: randomUUID() }, data.seats);
      assert.equal(missingShowtime.status, 404);
      assert.equal(missingShowtime.body.error.code, 'SHOWTIME_NOT_FOUND');

      [foreignRoom] = await db('rooms').insert({
        cinema_id: data.cinema.id,
        name: `C04 foreign room ${randomUUID()}`,
      }).returning(['id']);
      [foreignSeat] = await db('seats').insert({
        room_id: foreignRoom.id,
        row_label: 'Z',
        seat_number: 1,
        seat_type: 'standard',
      }).returning(['id']);
      const wrongRoom = await hold(data.showtime, [foreignSeat.id]);
      assert.equal(wrongRoom.status, 404);
      assert.equal(wrongRoom.body.error.code, 'SEAT_NOT_FOUND');

      await db('prices').where({ showtime_id: data.showtime.id }).del();
      const missingPrice = await hold(data.showtime, data.seats);
      assert.equal(missingPrice.status, 409);
      assert.equal(missingPrice.body.error.code, 'SEAT_PRICE_NOT_CONFIGURED');

      await db('showtimes').where({ id: data.showtime.id }).update({ status: 'draft' });
      const closedShowtime = await hold(data.showtime, data.seats);
      assert.equal(closedShowtime.status, 409);
      assert.equal(closedShowtime.body.error.code, 'SHOWTIME_NOT_OPEN');
      assert.equal(
        Number((await db('bookings')
          .where({ showtime_id: data.showtime.id })
          .count('* as count')
          .first()).count),
        0,
      );
    } finally {
      if (foreignSeat) await db('seats').where({ id: foreignSeat.id }).del();
      if (foreignRoom) await db('rooms').where({ id: foreignRoom.id }).del();
      await cleanup(data);
    }
  });

  await t.test('caps active holds at 20 seats per Guest email', async () => {
    const data = await fixture(21);
    try {
      const first = await hold(
        data.showtime,
        data.seats.slice(0, 20),
        randomUUID(),
        'hold-cap@example.invalid',
      );
      assert.equal(first.status, 201);
      const rejected = await hold(
        data.showtime,
        data.seats.slice(20),
        randomUUID(),
        'HOLD-CAP@example.invalid',
      );
      assert.equal(rejected.status, 429);
      assert.equal(rejected.body.error.code, 'BOOKING_HOLD_LIMIT_EXCEEDED');
      assert.equal(
        Number((await db('showtime_seats')
          .where({ showtime_id: data.showtime.id, status: 'held' })
          .count('* as count')
          .first()).count),
        20,
      );
      assert.equal(
        (await db('showtime_seats').where({ seat_id: data.seats[20] }).first()).status,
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

      const configuredSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
      try {
        delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
        const unavailable = await request(app)
          .delete(`/api/v1/bookings/${bookingId}/hold`)
          .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
        assert.equal(unavailable.status, 503);
        assert.equal(unavailable.body.error.code, 'BOOKING_ACCESS_UNAVAILABLE');
      } finally {
        process.env.BOOKING_ACCESS_TOKEN_SECRET = configuredSecret;
      }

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

  await t.test('release returns 503 when a supplied guest capability cannot be verified', async () => {
    const data = await fixture(1);
    const secret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
    try {
      const created = await hold(data.showtime, data.seats);
      assert.equal(created.status, 201);
      delete process.env.BOOKING_ACCESS_TOKEN_SECRET;
      const released = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(released.status, 503);
      assert.equal(released.body.error.code, 'BOOKING_ACCESS_UNAVAILABLE');
      assert.equal(
        (await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status,
        'held',
      );
    } finally {
      process.env.BOOKING_ACCESS_TOKEN_SECRET = secret;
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

      const emptyBearerOnRelease = await request(app).delete(url)
        .set('Authorization', '')
        .set('X-Guest-Checkout-Token', created.body.data.guestCheckoutToken);
      assert.equal(emptyBearerOnRelease.status, 401);
      assert.equal(emptyBearerOnRelease.headers['cache-control'], 'no-store');

      const emptyBearerOnCreate = await request(app).post('/api/v1/bookings')
        .set('Authorization', '')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          guestInfo: { fullName: 'C05 Guest', email: 'empty-auth@example.invalid', phone: '0901234567' },
        });
      assert.equal(emptyBearerOnCreate.status, 401);
      assert.equal(emptyBearerOnCreate.headers['cache-control'], 'no-store');

      const malformedBearer = await request(app).post('/api/v1/bookings')
        .set('Authorization', 'Basic not-a-bearer')
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(malformedBearer.status, 401);
      assert.equal(malformedBearer.headers['cache-control'], 'no-store');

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
      for (const [authorization, expectedStatus] of [
        ['Bearer invalid', 401],
        [bearer({ userId: randomUUID(), role: 'staff' }), 401],
      ]) {
        const rejected = await request(app).post('/api/v1/bookings')
          .set('Authorization', authorization)
          .set('Idempotency-Key', randomUUID())
          .send({
            showtimeId: data.showtime.id,
            seatIds: data.seats,
            guestInfo: { fullName: 'C04 Guest', email: 'c04@example.invalid', phone: '0901234567' },
          });
        assert.equal(rejected.status, expectedStatus);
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

      const conflictBeforeShowtimeLookup = await hold(
        { id: randomUUID() },
        data.seats,
        key,
      );
      assert.equal(conflictBeforeShowtimeLookup.status, 409);
      assert.equal(
        conflictBeforeShowtimeLookup.body.error.code,
        'IDEMPOTENCY_CONFLICT',
      );
    } finally {
      await cleanup(data);
    }
  });

  await t.test('enforces current customer role, verification and user lookup state', async () => {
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
        {
          id: userIds[2],
          email: `${userIds[2]}@example.invalid`,
          password_hash: 'test-only',
          role: 'customer',
          email_verified: true,
        },
      ]);

      for (const authorization of [
        bearer({ userId: userIds[0], role: 'customer' }),
        bearer({ userId: userIds[1], role: 'customer' }),
        bearer({ userId: randomUUID(), role: 'customer' }),
      ]) {
        const response = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', authorization)
          .set('Idempotency-Key', randomUUID())
          .send({ showtimeId: data.showtime.id, seatIds: data.seats });
        assert.equal(response.status, 401);
        assert.equal(response.body.error.code, 'UNAUTHORIZED');
        assert.equal(response.headers['cache-control'], 'no-store');
      }

      const authenticatedStaff = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', bearer({ userId: userIds[0], role: 'staff' }))
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(authenticatedStaff.status, 403);
      assert.equal(authenticatedStaff.body.error.code, 'FORBIDDEN_ROLE');
      assert.equal(authenticatedStaff.headers['cache-control'], 'no-store');

      const versioned = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', bearer({ userId: userIds[2], role: 'customer', authVersion: 0 }))
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      const hasAuthorizationVersion = await db.schema.hasColumn('users', 'authorization_version');
      assert.equal(versioned.status, hasAuthorizationVersion ? 201 : 503);
      if (!hasAuthorizationVersion) {
        assert.equal(versioned.body.error.code, 'AUTHORIZATION_UNAVAILABLE');
        assert.equal(versioned.headers['cache-control'], 'no-store');
      }
      assert.equal(Number((
        await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()
      ).n), hasAuthorizationVersion ? 1 : 0);
    } finally {
      await cleanup(data);
      await db('users').whereIn('id', userIds).del();
    }
  });

  await t.test('rejects restored-role tokens when A-07 authorization version is present', async () => {
    const data = await fixture(1);
    const userId = randomUUID();
    try {
      const hasAuthorizationVersion = await db.schema.hasColumn('users', 'authorization_version');
      await db('users').insert({
        id: userId,
        email: `${userId}@example.invalid`,
        password_hash: 'test-only',
        role: 'customer',
        email_verified: true,
        ...(hasAuthorizationVersion ? { authorization_version: 0 } : {}),
      });

      const staleCustomerToken = bearer({ userId, role: 'customer', authVersion: 0 });
      await db('users').where({ id: userId }).update({
        role: 'staff',
        ...(hasAuthorizationVersion ? { authorization_version: 1 } : {}),
      });
      await db('users').where({ id: userId }).update({
        role: 'customer',
        ...(hasAuthorizationVersion ? { authorization_version: 2 } : {}),
      });

      const restored = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', staleCustomerToken)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(restored.status, hasAuthorizationVersion ? 401 : 503);
      assert.equal(
        restored.body.error.code,
        hasAuthorizationVersion ? 'UNAUTHORIZED' : 'AUTHORIZATION_UNAVAILABLE',
      );
      assert.equal(restored.headers['cache-control'], 'no-store');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'available');
    } finally {
      await cleanup(data);
      await db('users').where({ id: userId }).del();
    }
  });

  await t.test('replay rejects a showtime that is no longer open without replacing the hold', async () => {
    for (const showtimeUpdate of [
      { status: 'cancelled' },
      { starts_at: db.raw("clock_timestamp() - interval '1 second'") },
    ]) {
      const data = await fixture(1);
      try {
        const key = randomUUID();
        const created = await hold(data.showtime, data.seats, key);
        assert.equal(created.status, 201);
        await db('showtimes').where({ id: data.showtime.id }).update(showtimeUpdate);

        const replay = await hold(data.showtime, data.seats, key);
        assert.equal(replay.status, 409);
        assert.equal(replay.body.error.code, 'SHOWTIME_NOT_OPEN');
        assert.equal((await db('bookings').where({ id: created.body.data.bookingId }).first()).status, 'pending');
        assert.equal(
          (await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status,
          'held',
        );
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('optional auth allows Guest only without Authorization and rejects wrong roles', async () => {
    const data = await fixture(1);
    const staffId = randomUUID();
    try {
      await db('users').insert({
        id: staffId,
        email: `${staffId}@example.invalid`,
        password_hash: 'test-only',
        role: 'staff',
        email_verified: true,
      });
      const emptyHeader = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', '')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          guestInfo: { fullName: 'C04 Guest', email: 'empty-auth@example.invalid', phone: '0901234567' },
        });
      assert.equal(emptyHeader.status, 401);
      assert.equal(emptyHeader.headers['cache-control'], 'no-store');

      const wrongRole = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', bearer({ userId: staffId, role: 'staff' }))
        .set('Idempotency-Key', randomUUID())
        .send({});
      assert.equal(wrongRole.status, 403);
      assert.equal(wrongRole.body.error.code, 'FORBIDDEN_ROLE');

      const guest = await hold(data.showtime, data.seats);
      assert.equal(guest.status, 201);
      assert.equal(guest.headers['cache-control'], 'no-store');
    } finally {
      await cleanup(data);
      await db('users').where({ id: staffId }).del();
    }
  });

  await t.test('enforces shared live authorization on create and release without mutating holds', async () => {
    const data = await fixture(1);
    const customerId = randomUUID();
    const missingId = randomUUID();
    const customerToken = bearer({ userId: customerId, role: 'customer' });
    try {
      await db('users').insert([
        {
          id: customerId,
          email: `${customerId}@example.invalid`,
          password_hash: 'test-only',
          role: 'customer',
          email_verified: true,
          authorization_version: 0,
        },
      ]);
      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', customerToken)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);
      const bookingId = created.body.data.bookingId;
      const releaseUrl = `/api/v1/bookings/${bookingId}/hold`;

      await db('users').where({ id: customerId }).update({
        role: 'staff',
        authorization_version: 1,
      });
      const staleCreate = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', customerToken)
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(staleCreate.status, 401);
      assert.equal((await request(app).delete(releaseUrl).set('Authorization', customerToken)).status, 401);

      await db('users').where({ id: customerId }).update({
        role: 'customer',
        authorization_version: 2,
      });
      const restoredRoleOldToken = await request(app)
        .delete(releaseUrl)
        .set('Authorization', customerToken);
      assert.equal(restoredRoleOldToken.status, 401);

      for (const rejectedToken of [
        bearer({ userId: missingId, role: 'customer' }),
        `${bearerWithAuthVersion(customerId, 2)} trailing`,
      ]) {
        const createResponse = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', rejectedToken)
          .set('Idempotency-Key', randomUUID())
          .send({ showtimeId: data.showtime.id, seatIds: data.seats });
        assert.equal(createResponse.status, 401);
        assert.equal((await request(app).delete(releaseUrl).set('Authorization', rejectedToken)).status, 401);
      }

      const heldSeat = await db('showtime_seats').where({ seat_id: data.seats[0] }).first();
      assert.equal(heldSeat.status, 'held');
      assert.equal(heldSeat.held_by_booking_id, bookingId);
      assert.equal(Number((await db('bookings')
        .where({ showtime_id: data.showtime.id })
        .count('* as count')
        .first()).count), 1);

      const released = await request(app)
        .delete(releaseUrl)
        .set('Authorization', bearerWithAuthVersion(customerId, 2));
      assert.equal(released.status, 200);
    } finally {
      await cleanup(data);
      await db('users').where({ id: customerId }).del();
    }
  });

  await t.test('returns 503 without guest fallback when authorization database fails', async () => {
    const failingDb = () => {
      throw new Error('authorization database unavailable');
    };
    const failingApp = createApp({ database: failingDb });
    failingApp.locals.jwtSecret = TEST_JWT_SECRET;
    const token = bearer({ userId: randomUUID(), role: 'customer' });
    const create = await request(failingApp)
      .post('/api/v1/bookings')
      .set('Authorization', token)
      .set('Idempotency-Key', randomUUID())
      .send({
        showtimeId: randomUUID(),
        seatIds: [randomUUID()],
        guestInfo: {
          fullName: 'Must Not Fallback',
          email: 'no-fallback@example.invalid',
          phone: '0901234567',
        },
      });
    assert.equal(create.status, 503);
    assert.equal(create.body.error.code, 'AUTH_DATABASE_UNAVAILABLE');
    assert.equal(create.headers['cache-control'], 'no-store');

    const release = await request(failingApp)
      .delete(`/api/v1/bookings/${randomUUID()}/hold`)
      .set('Authorization', token);
    assert.equal(release.status, 503);
    assert.equal(release.body.error.code, 'AUTH_DATABASE_UNAVAILABLE');
    assert.equal(release.headers['cache-control'], 'no-store');
  });

  await t.test('guest capability cannot release a customer booking', async () => {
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
      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', bearer({ userId, role: 'customer' }))
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);
      const expiresAt = Math.floor(Date.now() / 1000) + 600;
      const response = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('X-Guest-Checkout-Token', guestToken(created.body.data.bookingId, expiresAt));
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'BOOKING_NOT_FOUND');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
    } finally {
      await cleanup(data);
      await db('users').where({ id: userId }).del();
    }
  });

  await t.test('a Customer cannot release a Guest booking hold: 404 and the hold stays', async () => {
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
      const created = await hold(data.showtime, data.seats);
      const response = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('Authorization', bearer({ userId, role: 'customer' }));
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'BOOKING_NOT_FOUND');
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
    } finally {
      await cleanup(data);
      await db('users').where({ id: userId }).del();
    }
  });

  await t.test('another Customer gets the same 404 as a missing booking and the hold stays', async () => {
    const data = await fixture(1);
    const ownerId = randomUUID();
    const otherId = randomUUID();
    try {
      for (const id of [ownerId, otherId]) {
        await db('users').insert({
          id,
          email: `${id}@example.invalid`,
          password_hash: 'test-only',
          role: 'customer',
          email_verified: true,
        });
      }
      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', bearer({ userId: ownerId, role: 'customer' }))
        .set('Idempotency-Key', randomUUID())
        .send({ showtimeId: data.showtime.id, seatIds: data.seats });
      assert.equal(created.status, 201);
      const foreign = await request(app)
        .delete(`/api/v1/bookings/${created.body.data.bookingId}/hold`)
        .set('Authorization', bearer({ userId: otherId, role: 'customer' }));
      const missing = await request(app)
        .delete(`/api/v1/bookings/${randomUUID()}/hold`)
        .set('Authorization', bearer({ userId: otherId, role: 'customer' }));
      assert.equal(foreign.status, 404);
      assert.equal(missing.status, 404);
      assert.deepEqual(foreign.body.error.code, missing.body.error.code);
      assert.equal((await db('showtime_seats').where({ seat_id: data.seats[0] }).first()).status, 'held');
    } finally {
      await cleanup(data);
      await db('users').whereIn('id', [ownerId, otherId]).del();
    }
  });

  await t.test('rejects duplicate combos and invalid booking amounts', async () => {
    const data = await fixture(1);
    const productIds = [randomUUID(), randomUUID()];
    try {
      await db('products').insert([
        { id: productIds[0], name: `C04 product A ${randomUUID()}`, price_vnd: 10000 },
        { id: productIds[1], name: `C04 product B ${randomUUID()}`, price_vnd: 2147483647 },
      ]);
      const send = (combos) => request(app)
        .post('/api/v1/bookings')
        .set('Idempotency-Key', randomUUID())
        .send({
          showtimeId: data.showtime.id,
          seatIds: data.seats,
          combos,
          guestInfo: {
            fullName: 'C04 Guest',
            email: 'amount@example.invalid',
            phone: '0901234567',
          },
        });
      const duplicate = await send([
        { productId: productIds[0], quantity: 1 },
        { productId: productIds[0].toUpperCase(), quantity: 1 },
      ]);
      assert.equal(duplicate.status, 400);
      assert.equal(duplicate.body.error.code, 'VALIDATION_ERROR');

      await db('prices').where({ showtime_id: data.showtime.id }).update({ amount_vnd: -1 });
      const negativeSeat = await send([]);
      assert.equal(negativeSeat.status, 409);
      assert.equal(negativeSeat.body.error.code, 'PRICE_INVALID');
      await db('prices').where({ showtime_id: data.showtime.id }).update({ amount_vnd: 85000 });

      await assert.rejects(
        () => db('products').where({ id: productIds[0] }).update({ price_vnd: -1 }),
        (error) => error.code === '23514',
      );

      const overflow = await send([{ productId: productIds[1], quantity: 1 }]);
      assert.equal(overflow.status, 409);
      assert.equal(overflow.body.error.code, 'BOOKING_AMOUNT_OUT_OF_RANGE');
      assert.equal(Number((await db('bookings').where({ showtime_id: data.showtime.id }).count('* as n').first()).n), 0);
    } finally {
      await cleanup(data);
      await db('products').whereIn('id', productIds).del();
    }
  });

  await t.test('uses the committed seat price while a concurrent update waits', async () => {
    const data = await fixture(1);
    const price = await db('prices').where({ showtime_id: data.showtime.id }).first();
    let trx;
    let pendingBooking;
    try {
      trx = await db.transaction();
      await trx('prices').where({ id: price.id }).forUpdate().first();
      pendingBooking = hold(data.showtime, data.seats).then((response) => response);
      let blocked = false;
      for (let attempt = 0; attempt < 30 && !blocked; attempt += 1) {
        const result = await db.raw(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
          + "AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%prices%'",
        );
        blocked = result.rows.length > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true);
      await trx('prices').where({ id: price.id }).update({ amount_vnd: 99000 });
      await trx.commit();
      trx = null;

      const created = await pendingBooking;
      assert.equal(created.status, 201);
      assert.equal(created.body.data.totalAmountVnd, 99000);
      const bookingSeat = await db('booking_seats')
        .where({ booking_id: created.body.data.bookingId })
        .first();
      assert.equal(bookingSeat.unit_price_vnd, 99000);
    } finally {
      if (trx) await trx.rollback();
      if (pendingBooking) await pendingBooking;
      await cleanup(data);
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
