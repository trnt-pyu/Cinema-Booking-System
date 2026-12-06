/**
 * C-06/D-05: Payment confirmation and Ticket issuance integration test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/payment.confirmation-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { testServiceIdentities } from '../helpers/service-identities.js';
import { SERVICE_SCOPES as D12_SCOPES, SERVICE_TOKEN_HEADER as D12_HEADER } from '../../src/security/service-token.js';
import { createApp } from '../../src/app.js';
import { isConfirmedBookingPayload } from '../../src/modules/ticket/ticket.contract.js';
import { signInternalRequest } from '../../src/modules/payment/internal-signing.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
if (decodeURIComponent(new URL(connection).pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test Payment confirmation against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const app = createApp({ database: db });
app.locals.internalApiKey = 'c06-test-internal-api-key-at-least-32-bytes';
const signingSecret = 'c06-integration-internal-signing-secret-at-least-32-bytes';
const d12Keys = testServiceIdentities();
app.locals.internalHmacSecret = signingSecret;
app.locals.serviceIdentity = d12Keys.core;
const id = (row) => row.id;

async function insertId(trx, table, row) {
  const [result] = await trx(table).insert(row).returning('id');
  return id(result);
}

async function createBookingFixture(
  trx,
  { showtimeId, roomId, seatNumber, holdExpired = false, status = 'succeeded' },
) {
  const bookingId = await insertId(trx, 'bookings', {
    showtime_id: showtimeId,
    status: 'pending',
    guest_email: 'c06-qa@example.invalid',
    reference_code: `C06-${randomUUID()}`,
    total_amount_vnd: 85000,
  });
  const seatId = await insertId(trx, 'seats', {
    room_id: roomId,
    row_label: 'C',
    seat_number: seatNumber,
  });
  const showtimeSeatId = await insertId(trx, 'showtime_seats', {
    showtime_id: showtimeId,
    seat_id: seatId,
    status: 'held',
    held_by_booking_id: bookingId,
    hold_expires_at: holdExpired
      ? new Date(Date.now() - 60_000)
      : new Date(Date.now() + 10 * 60_000),
  });
  const bookingSeatId = await insertId(trx, 'booking_seats', {
    booking_id: bookingId,
    showtime_seat_id: showtimeSeatId,
    unit_price_vnd: 85000,
  });
  const paymentId = await insertId(trx, 'payments', {
    booking_id: bookingId,
    amount_vnd: 85000,
    status,
    provider_reference: `SIM_PAY_${randomUUID()}`,
    paid_at: status === 'succeeded' ? new Date() : null,
  });
  return { bookingId, bookingSeatId, paymentId, showtimeSeatId, status };
}

test('C-06/D-05: trusted payment result confirms or cancels Booking atomically with Tickets', async (t) => {
  const fixtures = {
    cinemaId: null,
    roomId: null,
    movieId: null,
    showtimeId: null,
    bookings: [],
    seatIds: [],
  };

  t.after(async () => {
    try {
      if (fixtures.bookings.length) {
        await db('tickets').whereIn('booking_id', fixtures.bookings).del();
        await db('booking_seats').whereIn('booking_id', fixtures.bookings).del();
        await db('payments').whereIn('booking_id', fixtures.bookings).del();
        await db('bookings').whereIn('id', fixtures.bookings).del();
      }
      if (fixtures.showtimeId) {
        await db('showtime_seats').where({ showtime_id: fixtures.showtimeId }).del();
        await db('showtimes').where({ id: fixtures.showtimeId }).del();
      }
      if (fixtures.seatIds.length) await db('seats').whereIn('id', fixtures.seatIds).del();
      if (fixtures.movieId) await db('movies').where({ id: fixtures.movieId }).del();
      if (fixtures.roomId) await db('rooms').where({ id: fixtures.roomId }).del();
      if (fixtures.cinemaId) await db('cinemas').where({ id: fixtures.cinemaId }).del();
    } finally {
      await db.destroy();
    }
  });

  for (const table of ['bookings', 'booking_seats', 'showtime_seats', 'payments', 'tickets']) {
    assert.equal(await db.schema.hasTable(table), true, `Missing ${table}; run migrations first`);
  }

  fixtures.cinemaId = await insertId(db, 'cinemas', {
    name: `C06 CI ${randomUUID()}`,
    address: 'Local test only',
  });
  fixtures.roomId = await insertId(db, 'rooms', {
    cinema_id: fixtures.cinemaId,
    name: `C06 test room ${randomUUID()}`,
  });
  fixtures.movieId = await insertId(db, 'movies', {
    title: `C06 test movie ${randomUUID()}`,
    duration_minutes: 100,
  });
  fixtures.showtimeId = await insertId(db, 'showtimes', {
    movie_id: fixtures.movieId,
    room_id: fixtures.roomId,
    starts_at: '2030-06-20T10:00:00.000Z',
    ends_at: '2030-06-20T11:40:00.000Z',
    status: 'on_sale',
  });

  const [successful, failed, expired, expiredFailed, concurrent] = await db.transaction(async (trx) => {
    const fixtureContext = { showtimeId: fixtures.showtimeId, roomId: fixtures.roomId };
    const successfulBooking = await createBookingFixture(trx, {
      ...fixtureContext, seatNumber: 1,
    });
    fixtures.bookings.push(successfulBooking.bookingId);
    const failedBooking = await createBookingFixture(trx, {
      ...fixtureContext, seatNumber: 2, status: 'failed',
    });
    fixtures.bookings.push(failedBooking.bookingId);
    const expiredBooking = await createBookingFixture(trx, {
      ...fixtureContext, seatNumber: 3, holdExpired: true,
    });
    fixtures.bookings.push(expiredBooking.bookingId);
    const expiredFailedBooking = await createBookingFixture(trx, {
      ...fixtureContext, seatNumber: 5, holdExpired: true, status: 'failed',
    });
    fixtures.bookings.push(expiredFailedBooking.bookingId);
    const concurrentBooking = await createBookingFixture(trx, {
      ...fixtureContext, seatNumber: 4,
    });
    fixtures.bookings.push(concurrentBooking.bookingId);
    fixtures.seatIds = await trx('showtime_seats as ss')
      .join('booking_seats as bs', 'bs.showtime_seat_id', 'ss.id')
      .whereIn('bs.booking_id', fixtures.bookings)
      .pluck('ss.seat_id');
    return [
      successfulBooking,
      failedBooking,
      expiredBooking,
      expiredFailedBooking,
      concurrentBooking,
    ];
  });

  async function apply(fixture, overrides = {}) {
    const payment = await db('payments').where({ id: fixture.paymentId }).first();
    const payload = {
      paymentId: fixture.paymentId,
      providerReference: payment.provider_reference,
      status: fixture.status,
      amountVnd: 85000,
      paidAt: payment.paid_at ? new Date(payment.paid_at).toISOString() : null,
      ...overrides,
    };
    const body = JSON.stringify(payload);
    const path = `/internal/v1/bookings/${fixture.bookingId}/payment-result`;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    return request(app)
      .patch(path)
      .set('X-Internal-Api-Key', 'c06-test-internal-api-key-at-least-32-bytes')
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', fixture.paymentId)
      .set('X-Internal-Timestamp', timestamp)
      .set('X-Internal-Signature', signInternalRequest({
        body,
        source: 'payment-service',
        eventId: fixture.paymentId,
        timestamp,
        method: 'PATCH',
        path,
      }, signingSecret))
      .set('Content-Type', 'application/json')
      .send(body);
  }

  await t.test('payment amount must match both persisted Payment and Booking totals', async () => {
    const response = await apply(successful, { amountVnd: 84000 });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'PAYMENT_AMOUNT_MISMATCH');
    assert.equal((await db('bookings').where({ id: successful.bookingId }).first()).status, 'pending');
  });

  await t.test('successful payment sells held seats and issues a QR Ticket', async () => {
    const response = await apply(successful);
    assert.equal(response.status, 200);
    const result = response.body;
    assert.equal(result.status, 'confirmed');
    assert.equal(result.ticketsIssued, 1);
    assert.equal(isConfirmedBookingPayload(result.confirmedBooking), true);
    assert.deepEqual(result.confirmedBooking.bookingSeatIds, [successful.bookingSeatId]);
    const issuedTicket = await db('tickets').where({ booking_id: successful.bookingId }).first();
    assert.ok(issuedTicket);

    const seat = await db('showtime_seats').where({ id: successful.showtimeSeatId }).first();
    assert.equal(seat.status, 'sold');
    assert.equal(seat.held_by_booking_id, null);
  });

  await t.test('a reused Event ID with a conflicting payload is rejected', async () => {
    const response = await apply(successful, { providerReference: `OTHER_${randomUUID()}` });
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'PAYMENT_CALLBACK_CONFLICT');
    assert.equal((await db('tickets').where({ booking_id: successful.bookingId })).length, 1);
  });

  await t.test('an invalid internal HMAC signature is rejected before database mutation', async () => {
    const response = await request(app)
      .patch(`/internal/v1/bookings/${failed.bookingId}/payment-result`)
      .set('X-Internal-Api-Key', 'c06-test-internal-api-key-at-least-32-bytes')
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', failed.paymentId)
      .set('X-Internal-Timestamp', Math.floor(Date.now() / 1000).toString())
      .set('X-Internal-Signature', '0'.repeat(64))
      .send({
        paymentId: failed.paymentId,
        providerReference: 'invalid-signature',
        status: 'failed',
        amountVnd: 85000,
        paidAt: null,
      });
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'INVALID_SIGNATURE');
    assert.equal((await db('bookings').where({ id: failed.bookingId }).first()).status, 'pending');
  });

  await t.test('a repeated successful callback is acknowledged by the D-09 replay receipt', async () => {
    const response = await apply(successful);
    assert.equal(response.status, 200);
    assert.equal(response.body.duplicate, true);
    assert.equal(response.body.status, 'confirmed');
    assert.equal(response.body.ticketsIssued, 1);
    assert.equal(isConfirmedBookingPayload(response.body.confirmedBooking), true);
    assert.deepEqual(response.body.confirmedBooking.bookingSeatIds, [successful.bookingSeatId]);
    assert.equal((await db('tickets').where({ booking_id: successful.bookingId })).length, 1);
  });

  await t.test('a new Payment Event ID cannot reconfirm an already confirmed Booking', async () => {
    const differentPaymentId = randomUUID();
    const payment = await db('payments').where({ id: successful.paymentId }).first();
    const payload = {
      paymentId: differentPaymentId,
      providerReference: payment.provider_reference,
      status: 'succeeded',
      amountVnd: 85000,
      paidAt: new Date(payment.paid_at).toISOString(),
    };
    const body = JSON.stringify(payload);
    const path = `/internal/v1/bookings/${successful.bookingId}/payment-result`;
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await request(app)
      .patch(path)
      .set('X-Internal-Api-Key', 'c06-test-internal-api-key-at-least-32-bytes')
      .set(D12_HEADER, d12Keys.payment.issue(D12_SCOPES.paymentResult))
      .set('X-Internal-Source', 'payment-service')
      .set('X-Internal-Event-Id', differentPaymentId)
      .set('X-Internal-Timestamp', timestamp)
      .set('X-Internal-Signature', signInternalRequest({
        body,
        source: 'payment-service',
        eventId: differentPaymentId,
        timestamp,
        method: 'PATCH',
        path,
      }, signingSecret))
      .set('Content-Type', 'application/json')
      .send(body);

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_NOT_PENDING');
    assert.equal((await db('tickets').where({ booking_id: successful.bookingId })).length, 1);
  });

  await t.test('failed payment cancels the Booking, releases held seats, and issues no Ticket', async () => {
    const response = await apply(failed);
    assert.equal(response.status, 200);
    const result = response.body;
    assert.deepEqual(
      { status: result.status, ticketsIssued: result.ticketsIssued },
      { status: 'cancelled', ticketsIssued: 0 },
    );
    const seat = await db('showtime_seats').where({ id: failed.showtimeSeatId }).first();
    assert.equal(seat.status, 'available');
    assert.equal((await db('tickets').where({ booking_id: failed.bookingId })).length, 0);
  });

  await t.test('expired hold rejects successful confirmation and creates no Ticket', async () => {
    const response = await apply(expired);
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_HOLD_EXPIRED');
    assert.equal((await db('bookings').where({ id: expired.bookingId }).first()).status, 'pending');
    assert.equal((await db('tickets').where({ booking_id: expired.bookingId })).length, 0);
  });

  await t.test('failed payment is terminally acknowledged after Booking expiry', async () => {
    await db.transaction(async (trx) => {
      await trx('bookings')
        .where({ id: expiredFailed.bookingId })
        .update({ status: 'expired' });
      await trx('showtime_seats')
        .where({ held_by_booking_id: expiredFailed.bookingId })
        .update({
          status: 'available',
          held_by_booking_id: null,
          hold_expires_at: null,
        });
    });

    const first = await apply(expiredFailed);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, 'cancelled');
    assert.equal(first.body.ticketsIssued, 0);
    assert.equal((await db('bookings').where({ id: expiredFailed.bookingId }).first()).status, 'expired');
    assert.equal((await db('tickets').where({ booking_id: expiredFailed.bookingId })).length, 0);

    const duplicate = await apply(expiredFailed);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(duplicate.body.status, 'cancelled');
    assert.equal(duplicate.body.ticketsIssued, 0);
  });

  await t.test('concurrent callbacks consume one D-09 receipt and issue one Ticket', async () => {
    const [first, second] = await Promise.all([apply(concurrent), apply(concurrent)]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.deepEqual([first.body.duplicate === true, second.body.duplicate === true].sort(), [false, true]);
    assert.equal((await db('tickets').where({ booking_id: concurrent.bookingId })).length, 1);
  });
});
