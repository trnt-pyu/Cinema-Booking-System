/**
 * D-05: Real PostgreSQL Ticket Issuance integration tests.
 * Explicitly restricted to an isolated database named cinema_test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/ticket.issuance-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import {
  issueTicketsForConfirmedBooking,
  rotateTicketQrForAuthorizedBooking,
  verifyTicketQrToken,
} from '../../src/modules/ticket/ticket.service.js';
import { hashTicketQr, hashTicketManualCode } from '../../src/modules/ticket/ticket.crypto.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
const parsed = new URL(connection);
if (decodeURIComponent(parsed.pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test Ticket Issuance against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });

function mustThrowCode(code) {
  return (error) => error?.code === code;
}

const id = (row) => row.id;
async function insertId(trx, table, row) {
  const [result] = await trx(table).insert(row).returning('id');
  return id(result);
}

test('D-05: confirmed booking, idempotent retry, concurrency, QR, rollback', async (t) => {
  const fixtures = { cinemaId: null, roomId: null, movieId: null, showtimeId: null, bookingIds: [] };

  t.after(async () => {
    try {
      if (fixtures.bookingIds.length) {
        await db('tickets').whereIn('booking_id', fixtures.bookingIds).del();
        await db('booking_seats').whereIn('booking_id', fixtures.bookingIds).del();
        await db('bookings').whereIn('id', fixtures.bookingIds).del();
      }
      if (fixtures.showtimeId) {
        await db('showtime_seats').where({ showtime_id: fixtures.showtimeId }).del();
        await db('showtimes').where({ id: fixtures.showtimeId }).del();
      }
      if (fixtures.movieId) await db('movies').where({ id: fixtures.movieId }).del();
      if (fixtures.roomId) {
        await db('seats').where({ room_id: fixtures.roomId }).del();
        await db('rooms').where({ id: fixtures.roomId }).del();
      }
      if (fixtures.cinemaId) await db('cinemas').where({ id: fixtures.cinemaId }).del();
    } finally {
      await db.destroy();
    }
  });

  const necessaryTables = ['bookings', 'booking_seats', 'showtime_seats', 'tickets'];
  for (const name of necessaryTables) {
    assert.equal(await db.schema.hasTable(name), true, `Missing table ${name}; run migrations first`);
  }

  const cinemaId = await insertId(db, 'cinemas', { name: `D05 CI ${randomUUID()}`, address: 'Local test only' });
  fixtures.cinemaId = cinemaId;
  const roomId = await insertId(db, 'rooms', { cinema_id: cinemaId, name: 'D05 test room' });
  fixtures.roomId = roomId;
  const movieId = await insertId(db, 'movies', { title: 'D05 test movie', duration_minutes: 100 });
  fixtures.movieId = movieId;
  const showtimeId = await insertId(db, 'showtimes', {
    movie_id: movieId,
    room_id: roomId,
    starts_at: '2030-06-20T10:00:00.000Z',
    ends_at: '2030-06-20T11:40:00.000Z',
    status: 'on_sale',
  });
  fixtures.showtimeId = showtimeId;

  const showtimeSeatIds = [];
  for (let n = 1; n <= 5; n += 1) {
    const seatId = await insertId(db, 'seats', {
      room_id: roomId, row_label: 'D', seat_number: n,
    });
    const showtimeSeatId = await insertId(db, 'showtime_seats', {
      showtime_id: showtimeId, seat_id: seatId, status: 'sold',
    });
    showtimeSeatIds.push(showtimeSeatId);
  }

  async function makeBooking(status, seatPositions) {
    const bookingId = await insertId(db, 'bookings', {
      showtime_id: showtimeId,
      status,
      guest_email: 'd05-qa@example.invalid',
      reference_code: `D05-${randomUUID()}`,
      total_amount_vnd: seatPositions.length * 85000,
    });
    fixtures.bookingIds.push(bookingId);
    for (const pos of seatPositions) {
      await insertId(db, 'booking_seats', {
        booking_id: bookingId,
        showtime_seat_id: showtimeSeatIds[pos],
        unit_price_vnd: 85000,
      });
    }
    return bookingId;
  }

  const booking = await makeBooking('confirmed', [0, 1]);
  const concurrentBooking = await makeBooking('confirmed', [2]);
  const pendingBooking = await makeBooking('pending', [3]);
  const rollbackBooking = await makeBooking('confirmed', [4]);

  let created;
  await t.test('confirmed Booking creates exactly one Ticket per BookingSeat', async () => {
    created = await db.transaction((trx) => issueTicketsForConfirmedBooking(trx, booking));
    assert.equal(created.createdCount, 2);
    assert.equal(created.alreadyIssuedCount, 0);
    assert.equal(created.tickets.length, 2);
    assert.notEqual(created.tickets[0].qrCode, created.tickets[1].qrCode);
    assert.equal((await db('tickets').where({ booking_id: booking })).length, 2);
    for (const ticket of created.tickets) {
      const stored = await db('tickets').where({ id: ticket.ticketId }).first();
      assert.equal(stored.booking_seat_id, ticket.bookingSeatId);
      assert.equal(stored.qr_token_hash, hashTicketQr(ticket.qrCode));
      assert.notEqual(stored.qr_token_hash, ticket.qrCode);
      assert.equal(stored.manual_code_hash, hashTicketManualCode(ticket.manualCode));
      assert.notEqual(stored.manual_code_hash, ticket.manualCode);
      assert.equal(stored.status, 'valid');
      assert.equal((await verifyTicketQrToken(db, ticket.qrCode)).valid, true);
    }
  });

  await t.test('repeated confirmation is idempotent and never exposes old QR', async () => {
    const repeated = await db.transaction((trx) => issueTicketsForConfirmedBooking(trx, booking));
    assert.equal(repeated.createdCount, 0);
    assert.equal(repeated.alreadyIssuedCount, 2);
    assert.deepEqual(repeated.tickets.map((x) => x.ticketId), created.tickets.map((x) => x.ticketId));
    assert.ok(repeated.tickets.every((x) => x.qrCode === null && x.manualCode === null && !x.newlyIssued));
  });

  await t.test('pending Booking and missing Booking cannot issue Tickets', async () => {
    await assert.rejects(
      () => db.transaction((trx) => issueTicketsForConfirmedBooking(trx, pendingBooking)),
      mustThrowCode('BOOKING_NOT_CONFIRMED'),
    );
    await assert.rejects(
      () => db.transaction((trx) => issueTicketsForConfirmedBooking(trx, randomUUID())),
      mustThrowCode('BOOKING_NOT_FOUND'),
    );
    assert.equal((await db('tickets').where({ booking_id: pendingBooking })).length, 0);
  });

  await t.test('concurrent requests serialize on the same Booking row', async () => {
    const [a, b] = await Promise.all([
      db.transaction((trx) => issueTicketsForConfirmedBooking(trx, concurrentBooking)),
      db.transaction((trx) => issueTicketsForConfirmedBooking(trx, concurrentBooking)),
    ]);
    assert.equal(a.createdCount + b.createdCount, 1);
    assert.equal(a.alreadyIssuedCount + b.alreadyIssuedCount, 1);
    assert.equal((await db('tickets').where({ booking_id: concurrentBooking })).length, 1);
    assert.equal(a.tickets[0].ticketId, b.tickets[0].ticketId);
  });

  await t.test('invalid QR fails; authorized rotation invalidates the old token', async () => {
    assert.deepEqual(await verifyTicketQrToken(db, 'invalid-token'), { valid: false, reason: 'INVALID_QR' });
    assert.deepEqual(await verifyTicketQrToken(db, 'ctk_v1_' + 'A'.repeat(43)), { valid: false, reason: 'INVALID_QR' });
    const original = created.tickets[0];
    await assert.rejects(
      () => db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
        ticketId: original.ticketId,
        verifiedBookingId: concurrentBooking,
      })),
      mustThrowCode('TICKET_NOT_FOUND'),
    );
    const next = await db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
      ticketId: original.ticketId,
      verifiedBookingId: booking,
    }));
    assert.notEqual(next.qrCode, original.qrCode);
    assert.notEqual(next.manualCode, original.manualCode);
    const stored = await db('tickets').where({id: original.ticketId}).first();
    assert.equal(stored.manual_code_hash, hashTicketManualCode(next.manualCode));
    assert.equal((await verifyTicketQrToken(db, original.qrCode)).valid, false);
    assert.equal((await verifyTicketQrToken(db, next.qrCode)).valid, true);
    await db('tickets').where({ id: original.ticketId }).update({ status: 'used' });
    assert.equal((await verifyTicketQrToken(db, next.qrCode)).valid, false);
    await assert.rejects(
      () => db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
        ticketId: original.ticketId,
        verifiedBookingId: booking,
      })),
      mustThrowCode('TICKET_NOT_VALID'),
    );
  });

  await t.test('outer transaction rollback removes all issued Tickets', async () => {
    const sentinel = new Error('D05_FORCED_ROLLBACK');
    await assert.rejects(
      () => db.transaction(async (trx) => {
        await issueTicketsForConfirmedBooking(trx, rollbackBooking);
        throw sentinel;
      }),
      (error) => error === sentinel,
    );
    assert.equal((await db('tickets').where({ booking_id: rollbackBooking })).length, 0);
  });
});
