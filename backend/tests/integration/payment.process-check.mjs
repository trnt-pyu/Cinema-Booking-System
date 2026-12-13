/**
 * C-06: PostgreSQL Payment Simulator, ownership and idempotency integration test.
 * Usage: TEST_DATABASE_URL=postgres://.../cinema_test node --test tests/integration/payment.process-check.mjs
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { createSecurityLogger } from '../../src/config/security-logger.js';
import test from 'node:test';
import knex from 'knex';
import { openD12RuntimePool } from '../helpers/d12-role-pools.js';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import { testServiceIdentities } from '../helpers/service-identities.js';
import { SERVICE_SCOPES as D12_SCOPES, SERVICE_TOKEN_HEADER as D12_HEADER } from '../../src/security/service-token.js';
import { createApp } from '../../src/app.js';
import { createPaymentApp } from '../../src/payment-app.js';
import { createCorePaymentClient } from '../../src/modules/payment/core-client.js';
import { createPaymentRefundClient } from '../../src/security/refund-client.js';
import { signInternalRequest } from '../../src/modules/payment/internal-signing.js';
import { signRequestCorrelation } from '../../src/security/request-correlation.js';
import {
  reconcilePaymentConfirmation,
  processInternalRefund,
  reserveCancellationPayment,
  refundCancellationPayment,
  PaymentServiceError,
} from '../../src/modules/payment/payment.service.js';
import {
  createGuestCheckoutToken,
} from '../../src/modules/payment/guest-checkout-token.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must be set to an isolated cinema_test database');
if (decodeURIComponent(new URL(connection).pathname.substring(1)) !== 'cinema_test') {
  throw new Error('Refusing to test Payment Simulator against a database other than cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const guestSecret = 'c06-integration-guest-checkout-secret-at-least-32-bytes';
const signingSecret = 'c06-integration-internal-signing-secret-at-least-32-bytes';
const d12Keys = testServiceIdentities();

async function insertId(trx, table, row) {
  const [result] = await trx(table).insert(row).returning('id');
  return result.id;
}

test('C-06: simulator ownership, idempotency and Ticket integration', async (t) => {
  let coreServer;
  let app;
  let coreRestricted;
  let paymentRestricted;
  let expireBeforeCoreBookingId = null;
  let expireFailedBeforeCoreBookingId = null;
  let releaseBeforeCoreBookingId = null;
  let unavailableCoreBookingId = null;
  let terminalFailureBookingId = null;
  let lostCoreResponseBookingId = null;
  const fixtures = {
    cinemaId: null,
    roomId: null,
    movieId: null,
    showtimeId: null,
    userIds: [],
    bookings: [],
    seats: [],
    cancellationEvents: [],
  };

  t.after(async () => {
    try {
      if (coreServer?.listening) {
        await new Promise((resolve, reject) => {
          coreServer.close((error) => (error ? reject(error) : resolve()));
        });
      }
      if (fixtures.bookings.length) {
        await db('payment_internal_event_receipts').whereIn('event_id', fixtures.cancellationEvents).del();
        await db('tickets').whereIn('booking_id', fixtures.bookings).del();
        await db('booking_seats').whereIn('booking_id', fixtures.bookings).del();
        await db('payment_cancellation_reservations')
          .whereIn('booking_id', fixtures.bookings).del();
        await db('payment_refunds')
          .whereIn('payment_id', db('payments')
            .whereIn('booking_id', fixtures.bookings)
            .select('id'))
          .del();
        await db('payments').whereIn('booking_id', fixtures.bookings).del();
        await db('bookings').whereIn('id', fixtures.bookings).del();
      }
      if (fixtures.showtimeId) {
        await db('showtime_seats').where({ showtime_id: fixtures.showtimeId }).del();
        await db('showtimes').where({ id: fixtures.showtimeId }).del();
      }
      if (fixtures.seats.length) await db('seats').whereIn('id', fixtures.seats).del();
      if (fixtures.movieId) await db('movies').where({ id: fixtures.movieId }).del();
      if (fixtures.roomId) await db('rooms').where({ id: fixtures.roomId }).del();
      if (fixtures.cinemaId) await db('cinemas').where({ id: fixtures.cinemaId }).del();
      if (fixtures.userIds.length) await db('users').whereIn('id', fixtures.userIds).del();
    } finally {
      await Promise.all([db.destroy(), coreRestricted?.destroy(), paymentRestricted?.destroy()]);
    }
  });

  // Register cleanup before opening either runtime pool; a failed second open
  // must still close the first connection and fixture pool.
  coreRestricted = await openD12RuntimePool(connection, 'core');
  paymentRestricted = await openD12RuntimePool(connection, 'payment');
  const coreDatabase = coreRestricted ?? db;
  const paymentDatabase = paymentRestricted ?? db;

  for (const table of ['users', 'bookings', 'booking_seats', 'showtime_seats', 'payments', 'tickets']) {
    assert.equal(await db.schema.hasTable(table), true, `Missing ${table}; run migrations first`);
  }
  assert.equal(await db.schema.hasColumn('payments', 'idempotency_key'), true);

  fixtures.cinemaId = await insertId(db, 'cinemas', {
    name: `C06 payment CI ${randomUUID()}`,
    address: 'Local test only',
  });
  fixtures.roomId = await insertId(db, 'rooms', {
    cinema_id: fixtures.cinemaId,
    name: `C06 payment room ${randomUUID()}`,
  });
  fixtures.movieId = await insertId(db, 'movies', {
    title: `C06 payment movie ${randomUUID()}`,
    duration_minutes: 100,
  });
  fixtures.showtimeId = await insertId(db, 'showtimes', {
    movie_id: fixtures.movieId,
    room_id: fixtures.roomId,
    starts_at: '2030-06-20T10:00:00.000Z',
    ends_at: '2030-06-20T11:40:00.000Z',
    status: 'on_sale',
  });
  const customerId = await insertId(db, 'users', {
    email: `c06-${randomUUID()}@example.invalid`,
    password_hash: 'integration-only-unused-hash',
    role: 'customer',
    email_verified: true,
  });
  fixtures.userIds.push(customerId);
  const otherCustomerId = await insertId(db, 'users', {
    email: `c06-other-${randomUUID()}@example.invalid`,
    password_hash: 'integration-only-unused-hash',
    role: 'customer',
    email_verified: true,
  });
  fixtures.userIds.push(otherCustomerId);

  const coreLogs = []; const paymentLogs = [];
  const capture = (records, service) => createSecurityLogger(new Writable({ write(chunk, _encoding, done) {
    for (const line of String(chunk).trim().split('\n').filter(Boolean)) {
      const record = JSON.parse(line);
      if (record.event === 'http_request' || record.event === 'payment_core_request') records.push(record);
    }
    done();
  } }), service);
  const coreLogger = capture(coreLogs, 'cinema-core');
  const paymentLogger = capture(paymentLogs, 'cinema-payment');
  const coreApp = createApp({ database: coreDatabase, logger: coreLogger });
  coreApp.locals.jwtSecret = TEST_JWT_SECRET;
  coreApp.locals.internalApiKey = 'c06-integration-internal-api-key-for-ci-only';
  coreApp.locals.internalHmacSecret = signingSecret;
  coreApp.locals.serviceIdentity = d12Keys.core;
  coreServer = coreApp.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    coreServer.once('listening', resolve);
    coreServer.once('error', reject);
  });
  const coreClient = createCorePaymentClient({
    baseUrl: `http://127.0.0.1:${coreServer.address().port}`,
    internalApiKey: 'c06-integration-internal-api-key-for-ci-only',
    internalSigningSecret: signingSecret,
    serviceIdentity: d12Keys.payment,
    logger: paymentLogger,
  });
  app = createPaymentApp({
    database: paymentDatabase,
    logger: paymentLogger,
    jwtSecret: TEST_JWT_SECRET,
    bookingAccessTokenSecret: guestSecret,
    coreClient: {
      async checkBookingPaymentAccess(access, options) {
        return coreClient.checkBookingPaymentAccess(access, options);
      },
      async confirmPayment(paymentResult, options) {
        if (paymentResult.bookingId === releaseBeforeCoreBookingId) {
          const released = await request(coreServer)
            .delete(`/api/v1/bookings/${paymentResult.bookingId}/hold`)
            .set('Authorization', customerAuth);
          if (released.status !== 200) {
            throw new PaymentServiceError(
              'TEST_RELEASE_FAILED',
              'Synthetic owner release did not complete',
              500,
            );
          }
        }
        // Synthetic race setup uses the fixture owner, not an application operation.
        // The actual Core confirmation below always goes through the signed HTTP client.
        if (paymentResult.bookingId === expireBeforeCoreBookingId) {
          await db('showtime_seats')
            .where({ held_by_booking_id: paymentResult.bookingId })
            .update({ hold_expires_at: new Date(Date.now() - 60_000) });
        }
        if (paymentResult.bookingId === expireFailedBeforeCoreBookingId) {
          await db.transaction(async (trx) => {
            await trx('bookings')
              .where({ id: paymentResult.bookingId, status: 'pending' })
              .update({ status: 'expired' });
            await trx('showtime_seats')
              .where({ held_by_booking_id: paymentResult.bookingId })
              .update({
                status: 'available',
                held_by_booking_id: null,
                hold_expires_at: null,
              });
          });
        }
        if (paymentResult.bookingId === unavailableCoreBookingId) {
          throw new PaymentServiceError(
            'CORE_CONFIRMATION_UNAVAILABLE',
            'Synthetic Core outage',
            503,
          );
        }
        if (paymentResult.bookingId === terminalFailureBookingId) {
          throw new PaymentServiceError(
            'CORE_CONFIRMATION_INVALID',
            'Synthetic permanent Core response mismatch',
            502,
          );
        }
        const result = await coreClient.confirmPayment(paymentResult, options);
        if (paymentResult.bookingId === lostCoreResponseBookingId) {
          throw new PaymentServiceError(
            'CORE_CONFIRMATION_UNAVAILABLE',
            'Synthetic lost Core response',
            503,
          );
        }
        return result;
      },
    },
    paymentSimulatorEnabled: true,
  });

  let seatNumber = 1;
  async function createBooking({ userId = customerId, holdExpired = false } = {}) {
    const bookingId = await db.transaction(async (trx) => {
      const booking = await insertId(trx, 'bookings', {
        user_id: userId,
        showtime_id: fixtures.showtimeId,
        status: 'pending',
        guest_email: userId ? null : 'c06-guest@example.invalid',
        reference_code: `C06-PAY-${randomUUID()}`,
        total_amount_vnd: 85000,
      });
      const seatId = await insertId(trx, 'seats', {
        room_id: fixtures.roomId,
        row_label: 'C',
        seat_number: seatNumber++,
      });
      fixtures.seats.push(seatId);
      const showtimeSeatId = await insertId(trx, 'showtime_seats', {
        showtime_id: fixtures.showtimeId,
        seat_id: seatId,
        status: 'held',
        held_by_booking_id: booking,
        hold_expires_at: holdExpired
          ? new Date(Date.now() - 60_000)
          : new Date(Date.now() + 10 * 60_000),
      });
      await trx('booking_seats').insert({
        booking_id: booking,
        showtime_seat_id: showtimeSeatId,
        unit_price_vnd: 85000,
      });
      return booking;
    });
    fixtures.bookings.push(bookingId);
    return bookingId;
  }

  const successfulBooking = await createBooking();
  const failedBooking = await createBooking();
  const expiredBooking = await createBooking({ holdExpired: true });
  const expiryRaceBooking = await createBooking();
  const releaseRaceBooking = await createBooking();
  const concurrentBooking = await createBooking();
  const concurrentDifferentKeyBooking = await createBooking();
  const guestBooking = await createBooking({ userId: null });
  const refundBooking = await createBooking();
  const keySourceBooking = await createBooking();
  const conflictingKeyBooking = await createBooking();
  const unavailableBooking = await createBooking();
  const terminalFailureBooking = await createBooking();
  const lostResponseBooking = await createBooking();
  const expiredFailedBooking = await createBooking();
  const customerAuth = bearer({ userId: customerId, role: 'customer' });
  app.locals.internalApiKey = 'c06-integration-internal-api-key-for-ci-only';
  app.locals.internalHmacSecret = signingSecret;
  app.locals.serviceIdentity = d12Keys.payment;

  function processPayment(bookingId, {
    key = randomUUID(),
    auth = customerAuth,
    guestToken,
    simulateOutcome = 'succeeded',
  } = {}) {
    const req = request(app)
      .post('/api/v1/payments/process')
      .set('Idempotency-Key', key)
      .send({ bookingId, paymentMethod: 'simulator_card', simulateOutcome });
    if (auth) req.set('Authorization', auth);
    if (guestToken) req.set('X-Guest-Checkout-Token', guestToken);
    return req;
  }

  await t.test('successful payment confirms booking and issues one Ticket', async () => {
    const key = randomUUID();
    const response = await processPayment(successfulBooking, { key });
    assertHttpResponse('/api/v1/payments/process','post',200,response);
    assert.equal(response.body.data.status, 'succeeded');
    const localId = response.headers['x-request-id'];
    assert.match(localId, /^[a-f0-9-]{36}$/);
    assert.ok(paymentLogs.some(log => log.event === 'http_request' && log.reqId === localId && log.service === 'cinema-payment'));
    for (const route of ['/internal/v1/bookings/:id/payment-access', '/internal/v1/bookings/:id/payment-result']) {
      const record = coreLogs.find(log => log.route === route && log.parentReqId === localId && log.statusCode === 200);
      assert.ok(record, `Missing authenticated correlation for ${route}`);
      assert.equal(record.service, 'cinema-core');
      assert.notEqual(record.reqId, localId);
    }
    assert.ok(response.body.data.paidAt);
    assert.equal((await db('bookings').where({ id: successfulBooking }).first()).status, 'confirmed');
    assert.equal((await db('tickets').where({ booking_id: successfulBooking })).length, 1);
    assert.equal((await db('payments').where({ booking_id: successfulBooking })).length, 1);

    const replay = await processPayment(successfulBooking, { key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.paymentId, response.body.data.paymentId);
    assert.equal(replay.body.data.paidAt, response.body.data.paidAt);
    assert.equal((await db('tickets').where({ booking_id: successfulBooking })).length, 1);

    const changedOutcome = await processPayment(successfulBooking, { key, simulateOutcome: 'failed' });
    assertHttpResponse('/api/v1/payments/process','post',409,changedOutcome);
    assert.equal(changedOutcome.body.error.code, 'IDEMPOTENCY_CONFLICT');
  });

  await t.test('failed simulation cancels the booking and releases seats without Tickets', async () => {
    const response = await processPayment(failedBooking, { simulateOutcome: 'failed' });
    assertHttpResponse('/api/v1/payments/process','post',200,response);
    assert.equal(response.body.data.status, 'failed');
    assert.equal(response.body.data.paidAt, null);
    assert.equal((await db('bookings').where({ id: failedBooking }).first()).status, 'cancelled');
    assert.equal(
      (await db('showtime_seats as ss')
        .join('booking_seats as bs', 'bs.showtime_seat_id', 'ss.id')
        .where('bs.booking_id', failedBooking)
        .first('ss.status')).status,
      'available',
    );
    assert.equal((await db('tickets').where({ booking_id: failedBooking })).length, 0);
  });

  await t.test('internal refund is idempotent and reuses refund:<paymentId>', async () => {
    const paymentResponse = await processPayment(refundBooking);
    assert.equal(paymentResponse.status, 200);
    const paymentId = paymentResponse.body.data.paymentId;
    const body = {
      paymentId,
      bookingId: refundBooking,
      amountVnd: 85000,
      reason: 'Customer cancellation before 120 minutes',
    };
    const send = () => request(app)
      .post('/internal/v1/payments/refund')
      .set(D12_HEADER, d12Keys.core.issue(D12_SCOPES.refund))
      .set('X-Internal-Api-Key', 'c06-integration-internal-api-key-for-ci-only')
      .set('Idempotency-Key', `refund:${paymentId}`)
      .send(body);

    const [first, replay] = await Promise.all([send(), send()]);
    assert.equal(first.status, 200);
    assert.equal(replay.status, 200);
    assert.equal(first.body.refundId, replay.body.refundId);
    assert.equal(first.body.status, 'refunded');
    assert.equal((await db('payment_refunds').where({ payment_id: paymentId })).length, 1);
    assert.equal((await db('payments').where({ id: paymentId }).first()).status, 'refunded');

    const conflicting = await request(app)
      .post('/internal/v1/payments/refund')
      .set(D12_HEADER, d12Keys.core.issue(D12_SCOPES.refund))
      .set('X-Internal-Api-Key', 'c06-integration-internal-api-key-for-ci-only')
      .set('Idempotency-Key', `refund:${paymentId}`)
      .send({ ...body, amountVnd: body.amountVnd - 1 });
    assert.equal(conflicting.status, 409);
    assert.equal(conflicting.body.error.code, 'IDEMPOTENCY_CONFLICT');
  });

  await t.test('D12 refund client -> actual Payment HTTP receiver -> PostgreSQL: authenticated first refund, concurrent replay and conflict', async () => {
    const bookingId = await createBooking();
    const paymentResponse = await processPayment(bookingId);
    assert.equal(paymentResponse.status, 200);
    const paymentId = paymentResponse.body.data.paymentId;
    const body = { paymentId, bookingId, amountVnd: 85000, reason: 'D12 isolated transport integration' };
    const key = `refund:${paymentId}`;
    const beforeTickets = await db('tickets').where({ booking_id: bookingId }).select('id', 'status').orderBy('id');
    assert.ok(beforeTickets.length > 0);
    const server = app.listen(0, '127.0.0.1');
    try {
      await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const options = {
        baseUrl, internalApiKey: app.locals.internalApiKey, serviceIdentity: d12Keys.core,
      };
      const wrongKey = createPaymentRefundClient({ ...options, internalApiKey: 'synthetic-invalid-api-key-at-least-32' });
      const deniedKey = await wrongKey.requestRefund(body, key);
      assert.equal(deniedKey.status, 401);
      assert.equal((await deniedKey.json()).error.code, 'UNAUTHORIZED');
      const wrongIdentity = createPaymentRefundClient({
        ...options, serviceIdentity: { issue: () => d12Keys.payment.issue(D12_SCOPES.paymentAccess) },
      });
      const deniedIdentity = await wrongIdentity.requestRefund(body, key);
      assert.equal(deniedIdentity.status, 401);
      assert.equal((await deniedIdentity.json()).error.code, 'INVALID_SERVICE_TOKEN');
      assert.equal((await db('payment_refunds').where({ payment_id: paymentId })).length, 0);
      assert.equal((await db('payments').where({ id: paymentId }).first()).status, 'succeeded');
      const client = createPaymentRefundClient(options);
      const responses = await Promise.all([client.requestRefund(body, key), client.requestRefund(body, key)]);
      assert.equal(responses[0].status, 200);
      assert.equal(responses[1].status, 200);
      const [first, replay] = await Promise.all(responses.map(response => response.json()));
      assert.equal(first.refundId, replay.refundId);
      assert.equal(first.status, 'refunded');
      assert.equal(replay.status, 'refunded');
      assert.equal(first.paymentId, paymentId);
      const conflict = await client.requestRefund({ ...body, amountVnd: body.amountVnd - 1 }, key);
      assert.equal(conflict.status, 409);
      assert.equal((await conflict.json()).error.code, 'IDEMPOTENCY_CONFLICT');
      const refunds = await db('payment_refunds').where({ payment_id: paymentId });
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].refund_idempotency_key, key);
      assert.equal((await db('payments').where({ id: paymentId }).first()).status, 'refunded');
      // Payment transport/receiver must not finalize Core's cancellation workflow.
      assert.equal((await db('bookings').where({ id: bookingId }).first()).status, 'confirmed');
      assert.deepEqual(await db('tickets').where({ booking_id: bookingId }).select('id', 'status').orderBy('id'), beforeTickets);
    } finally {
      await new Promise(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  });


  await t.test('failed Payment completes its outbox when the Booking expired before confirmation', async () => {
    const key = randomUUID();
    expireFailedBeforeCoreBookingId = expiredFailedBooking;
    let response;
    try {
      response = await processPayment(expiredFailedBooking, {
        key,
        simulateOutcome: 'failed',
      });
    } finally {
      expireFailedBeforeCoreBookingId = null;
    }

    assert.equal(response.status, 200);
    assert.equal(response.body.data.status, 'failed');
    assert.equal(response.body.data.confirmationStatus, 'completed');
    assert.equal((await db('bookings').where({ id: expiredFailedBooking }).first()).status, 'expired');
    assert.equal((await db('tickets').where({ booking_id: expiredFailedBooking })).length, 0);
    assert.equal((await db('payment_refunds').whereIn(
      'payment_id',
      db('payments').where({ booking_id: expiredFailedBooking }).select('id'),
    )).length, 0);

    const replay = await processPayment(expiredFailedBooking, {
      key,
      simulateOutcome: 'failed',
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.paymentId, response.body.data.paymentId);
    assert.equal(replay.body.data.confirmationStatus, 'completed');
  });

  await t.test('expired hold cannot be paid or confirmed', async () => {
    const response = await processPayment(expiredBooking);
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_HOLD_EXPIRED');
    assert.equal((await db('bookings').where({ id: expiredBooking }).first()).status, 'pending');
    assert.equal((await db('payments').where({ booking_id: expiredBooking })).length, 0);
    assert.equal((await db('tickets').where({ booking_id: expiredBooking })).length, 0);
  });

  await t.test('hold expiring after simulated capture is compensated as refunded', async () => {
    const key = randomUUID();
    expireBeforeCoreBookingId = expiryRaceBooking;
    let response;
    try {
      response = await processPayment(expiryRaceBooking, { key });
    } finally {
      expireBeforeCoreBookingId = null;
    }

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_HOLD_EXPIRED');
    const payment = await db('payments').where({ booking_id: expiryRaceBooking }).first();
    assert.equal(payment.status, 'refunded');
    assert.ok(payment.refunded_at);
    assert.equal((await db('bookings').where({ id: expiryRaceBooking }).first()).status, 'pending');
    assert.equal((await db('tickets').where({ booking_id: expiryRaceBooking })).length, 0);

    const replay = await processPayment(expiryRaceBooking, { key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.status, 'refunded');
  });

  await t.test('owner release racing confirmation is compensated as refunded', async () => {
    const key = randomUUID();
    releaseBeforeCoreBookingId = releaseRaceBooking;
    let response;
    try {
      response = await processPayment(releaseRaceBooking, { key });
    } finally {
      releaseBeforeCoreBookingId = null;
    }

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, 'BOOKING_NOT_PENDING');
    const payment = await db('payments').where({ booking_id: releaseRaceBooking }).first();
    assert.equal(payment.status, 'refunded');
    assert.ok(payment.refunded_at);
    assert.equal((await db('bookings').where({ id: releaseRaceBooking }).first()).status, 'cancelled');
    assert.equal((await db('tickets').where({ booking_id: releaseRaceBooking })).length, 0);

    const replay = await processPayment(releaseRaceBooking, { key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.paymentId, payment.id);
    assert.equal(replay.body.data.status, 'refunded');
  });

  await t.test('confirmation leases and outcomes serialize with the refund lock without holding it over HTTP', async () => {
    for (const phase of ['lease', 'completed', 'pending', 'compensation']) {
      const bookingId = await createBooking();
      const [payment] = await db('payments').insert({
        booking_id: bookingId,
        amount_vnd: 85000,
        status: 'succeeded',
      }).returning(['id']);
      await db('payment_confirmation_outbox').insert({
        payment_id: payment.id,
        event_id: randomUUID(),
        payload: { bookingId, paymentId: payment.id, status: 'succeeded' },
      });

      let held;
      let notify;
      const callbackEntered = new Promise((resolve) => { notify = resolve; });
      async function holdRefundLock() {
        held = await db.transaction();
        await held.raw("SET LOCAL statement_timeout = '3s'");
        await held.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`refund:${payment.id}`]);
      }
      if (phase === 'lease') await holdRefundLock();
      const client = {
        async confirmPayment() {
          if (phase !== 'lease') await holdRefundLock();
          notify();
          if (phase === 'pending') {
            throw new PaymentServiceError('CORE_CONFIRMATION_UNAVAILABLE', 'Synthetic outage', 503);
          }
          if (phase === 'compensation') {
            throw new PaymentServiceError('BOOKING_HOLD_EXPIRED', 'Synthetic expiration', 409);
          }
          return { bookingId, status: 'confirmed' };
        },
      };
      const operation = reconcilePaymentConfirmation(paymentDatabase, client, payment.id);
      operation.catch(() => {});
      const intentId = randomUUID();
      let reservationOperation;
      try {
        if (phase !== 'lease') {
          await Promise.race([
            callbackEntered,
            operation.then(
              () => { throw new Error('Confirmation completed before the callback acquired its lock'); },
              (error) => { throw error; },
            ),
          ]);
        }
        if (phase === 'compensation') {
          reservationOperation = reserveCancellationPayment(paymentDatabase, { bookingId, intentId });
          reservationOperation.catch(() => {});
        }
        const { rows: [{ pid }] } = await held.raw('SELECT pg_backend_pid() AS pid');
        let waiting = 0;
        const expectedWaiters = phase === 'compensation' ? 2 : 1;
        for (let attempt = 0; attempt < 100 && waiting < expectedWaiters; attempt += 1) {
          const result = await db.raw(`
            SELECT count(*)::int AS waiting FROM pg_locks holder
              JOIN pg_locks waiter ON waiter.locktype = holder.locktype
                AND waiter.database IS NOT DISTINCT FROM holder.database
                AND waiter.classid = holder.classid AND waiter.objid = holder.objid
                AND waiter.objsubid = holder.objsubid
              WHERE holder.pid = ? AND holder.locktype = 'advisory'
                AND holder.granted AND NOT waiter.granted
          `, [pid]);
          waiting = result.rows[0].waiting;
          if (waiting < expectedWaiters) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(waiting >= expectedWaiters, `${phase} must wait for the per-payment lock`);
      } finally {
        if (held) await held.commit();
      }
      if (phase === 'pending' || phase === 'compensation') {
        await assert.rejects(operation, (error) => error.code === (
          phase === 'pending' ? 'CORE_CONFIRMATION_UNAVAILABLE' : 'BOOKING_HOLD_EXPIRED'
        ));
      } else {
        await operation;
      }
      const outbox = await db('payment_confirmation_outbox').where({ payment_id: payment.id }).first();
      assert.equal(outbox.status, {
        lease: 'completed', completed: 'completed', pending: 'pending', compensation: 'refunded',
      }[phase]);
      if (reservationOperation) {
        assert.deepEqual(await reservationOperation, { status: 'pending', bookingId, intentId });
        assert.equal(await db('payment_cancellation_reservations').where({ booking_id: bookingId }).first(), undefined);
        assert.equal((await db('payment_refunds').where({ payment_id: payment.id })).length, 1);
      }
    }
  });

  await t.test('Payment reservation fences cancellation refunds and waits for confirmation', async () => {
    const bookingId = await createBooking();
    const response = await processPayment(bookingId);
    assert.equal(response.status, 200);
    const paymentId = response.body.data.paymentId;
    const intentId = randomUUID();
    await db('payment_confirmation_outbox').where({ payment_id: paymentId }).update({ status: 'processing' });
    assert.deepEqual(await reserveCancellationPayment(paymentDatabase, { bookingId, intentId }), {
      status: 'pending', bookingId, intentId,
    });
    assert.equal(await db('payment_cancellation_reservations').where({ booking_id: bookingId }).first(), undefined);
    await db('payment_confirmation_outbox').where({ payment_id: paymentId }).update({ status: 'completed' });

    const [reservation, replay] = await Promise.all([
      reserveCancellationPayment(paymentDatabase, { bookingId, intentId }),
      reserveCancellationPayment(paymentDatabase, { bookingId, intentId }),
    ]);
    assert.equal(reservation.status, 'reserved');
    assert.deepEqual(replay, reservation);
    await assert.rejects(
      () => reserveCancellationPayment(paymentDatabase, { bookingId, intentId: randomUUID() }),
      (error) => error.code === 'CANCELLATION_BINDING_CONFLICT',
    );
    const refund = {
      bookingId, intentId, paymentId, amountVnd: 85000,
      reservationVersion: reservation.reservationVersion,
      idempotencyKey: `refund:${paymentId}`,
    };
    await assert.rejects(
      () => processInternalRefund(paymentDatabase, refund),
      (error) => error.code === 'CANCELLATION_RESERVATION_REQUIRED',
    );
    await assert.rejects(
      () => refundCancellationPayment(paymentDatabase, { ...refund, reservationVersion: randomUUID() }),
      (error) => error.code === 'CANCELLATION_BINDING_CONFLICT',
    );
    const [first, second] = await Promise.all([
      refundCancellationPayment(paymentDatabase, refund),
      refundCancellationPayment(paymentDatabase, refund),
    ]);
    assert.deepEqual(first, second);
    assert.equal(first.status, 'refunded');
    assert.ok(first.refundedAt);
    assert.equal((await db('payment_refunds').where({ payment_id: paymentId })).length, 1);
    assert.deepEqual(await reserveCancellationPayment(paymentDatabase, { bookingId, intentId }), reservation);
  });

  await t.test('reservation tolerates settled failed attempts but blocks conflicting or in-flight attempts', async () => {
    const bookingId = await createBooking();
    const response = await processPayment(bookingId);
    assert.equal(response.status, 200);
    const paymentId = response.body.data.paymentId;
    const [failed] = await db('payments').insert({
      booking_id: bookingId, amount_vnd: 85000, status: 'failed',
    }).returning('id');
    await db('payment_confirmation_outbox').insert({
      payment_id: failed.id, event_id: randomUUID(), status: 'pending', payload: {},
    });
    const intentId = randomUUID();
    assert.deepEqual(await reserveCancellationPayment(paymentDatabase, { bookingId, intentId }), {
      status: 'pending', bookingId, intentId,
    });
    await db('payment_confirmation_outbox').where({ payment_id: failed.id }).update({ status: 'processing' });
    assert.deepEqual(await reserveCancellationPayment(paymentDatabase, { bookingId, intentId }), {
      status: 'pending', bookingId, intentId,
    });
    await db('payment_confirmation_outbox').where({ payment_id: failed.id }).update({ status: 'completed' });
    await db('payments').insert({ booking_id: bookingId, amount_vnd: 85000, status: 'failed' });
    const reservation = await reserveCancellationPayment(paymentDatabase, { bookingId, intentId });
    assert.equal(reservation.status, 'reserved');
    assert.equal(reservation.paymentId, paymentId);
    const refund = await refundCancellationPayment(paymentDatabase, {
      bookingId, intentId, paymentId, amountVnd: reservation.amountVnd,
      reservationVersion: reservation.reservationVersion, idempotencyKey: `refund:${paymentId}`,
    });
    assert.equal(refund.status, 'refunded');
    assert.deepEqual(await reserveCancellationPayment(paymentDatabase, { bookingId, intentId }), reservation);

    for (const status of ['pending', 'refunded', 'succeeded']) {
      const conflictingBooking = await createBooking();
      assert.equal((await processPayment(conflictingBooking)).status, 200);
      await db('payments').insert({ booking_id: conflictingBooking, amount_vnd: 85000, status });
      const conflictIntent = randomUUID();
      assert.deepEqual(await reserveCancellationPayment(paymentDatabase, {
        bookingId: conflictingBooking, intentId: conflictIntent,
      }), { status: 'pending', bookingId: conflictingBooking, intentId: conflictIntent });
      assert.equal(await db('payment_cancellation_reservations').where({ booking_id: conflictingBooking }).first(), undefined);
    }
  });

  await t.test('signed cancellation HTTP validates authentication, replay and fenced refund', async () => {
    const bookingId = await createBooking();
    const paymentResponse = await processPayment(bookingId);
    assert.equal(paymentResponse.status, 200);
    const paymentId = paymentResponse.body.data.paymentId;
    const intentId = randomUUID();
    fixtures.cancellationEvents.push(intentId);
    const cancellationApp = createPaymentApp({
      database: paymentDatabase,
      internalApiKey: app.locals.internalApiKey,
      internalHmacSecret: signingSecret,
      c10PaymentOwnershipEnabled: true,
    });
    cancellationApp.locals.serviceIdentity = d12Keys.payment;

    function signedRequest(path, body, scope, { key, invalidSignature = false } = {}) {
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const rawBody = JSON.stringify(body);
      const signature = signInternalRequest({
        body: rawBody, source: 'core-service', eventId: intentId, timestamp, method: 'POST', path,
      }, signingSecret);
      const requestId = randomUUID();
      const req = request(cancellationApp).post(path)
        .set('Content-Type', 'application/json')
        .set('X-Internal-Api-Key', app.locals.internalApiKey)
        .set(D12_HEADER, d12Keys.core.issue(scope))
        .set('X-Internal-Source', 'core-service')
        .set('X-Internal-Event-Id', intentId)
        .set('X-Internal-Timestamp', timestamp)
        .set('X-Internal-Signature', invalidSignature ? '0'.repeat(64) : signature)
        .set('X-Request-Id', requestId)
        .set('X-Internal-Request-Id-Proof', signRequestCorrelation(signingSecret, signature, requestId));
      if (key) req.set('Idempotency-Key', key);
      return req.send(rawBody);
    }

    const reservationPath = '/internal/v1/payments/cancellation-reservations';
    const requestBody = { bookingId, intentId };
    const invalid = await signedRequest(reservationPath, requestBody, D12_SCOPES.cancellationReserve, { invalidSignature: true });
    assert.equal(invalid.status, 401);
    const wrongScope = await signedRequest(reservationPath, requestBody, D12_SCOPES.refund);
    assert.equal(wrongScope.status, 401);
    const badCorrelation = await signedRequest(reservationPath, requestBody, D12_SCOPES.cancellationReserve)
      .set('X-Internal-Request-Id-Proof', '0'.repeat(64));
    assert.equal(badCorrelation.status, 401);
    const expired = await signedRequest(reservationPath, requestBody, D12_SCOPES.cancellationReserve)
      .set('X-Internal-Timestamp', '1000000000');
    assert.equal(expired.status, 401);
    const reserved = await signedRequest(reservationPath, requestBody, D12_SCOPES.cancellationReserve);
    assert.equal(reserved.status, 200);
    const replay = await signedRequest(reservationPath, requestBody, D12_SCOPES.cancellationReserve);
    assert.deepEqual(replay.body, reserved.body);
    const conflict = await signedRequest(reservationPath, { bookingId: randomUUID(), intentId }, D12_SCOPES.cancellationReserve);
    assert.equal(conflict.status, 409);

    const refundPath = '/internal/v1/payments/cancellation-refunds';
    const refundBody = {
      bookingId, intentId, paymentId, amountVnd: 85000, reservationVersion: reserved.body.reservationVersion,
    };
    const refund = await signedRequest(refundPath, refundBody, D12_SCOPES.refund, { key: `refund:${paymentId}` });
    assert.equal(refund.status, 200);
    assert.equal(refund.body.status, 'refunded');
    const refundedReplay = await signedRequest(refundPath, refundBody, D12_SCOPES.refund, { key: `refund:${paymentId}` });
    assert.deepEqual(refundedReplay.body, refund.body);
  });

  await t.test('durable reconciliation confirms a payment after a Core outage without client retry', async () => {
    unavailableCoreBookingId = unavailableBooking;
    let response;
    try {
      response = await processPayment(unavailableBooking);
    } finally {
      unavailableCoreBookingId = null;
    }
    assert.equal(response.status, 503);
    assert.equal((await db('bookings').where({ id: unavailableBooking }).first()).status, 'pending');
    assert.equal(
      (await db('payment_confirmation_outbox').where({
        payment_id: (await db('payments').where({ booking_id: unavailableBooking }).first()).id,
      }).first()).status,
      'pending',
    );

    const payment = await db('payments').where({ booking_id: unavailableBooking }).first();
    await db('payment_confirmation_outbox').where({ payment_id: payment.id })
      .update({ next_attempt_at: db.raw("clock_timestamp() - interval '1 second'") });
    await reconcilePaymentConfirmation(paymentDatabase, app.locals.coreClient, payment.id);
    assert.equal((await db('bookings').where({ id: unavailableBooking }).first()).status, 'confirmed');
    assert.equal((await db('tickets').where({ booking_id: unavailableBooking })).length, 1);
  });

  await t.test('unknown outcome remains retryable after the configured backoff threshold', async () => {
    terminalFailureBookingId = terminalFailureBooking;
    try {
      const response = await processPayment(terminalFailureBooking);
      assert.equal(response.status, 502);
      const payment = await db('payments')
        .where({ booking_id: terminalFailureBooking })
        .first(['id']);
      await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id })
        .update({
          attempts: 19,
          next_attempt_at: db.raw("clock_timestamp() - interval '1 second'"),
        });
      await assert.rejects(
        () => reconcilePaymentConfirmation(paymentDatabase, app.locals.coreClient, payment.id),
        (error) => error.code === 'CORE_CONFIRMATION_INVALID',
      );
      const confirmation = await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id })
        .first(['status', 'attempts', 'last_error', 'completed_at', 'next_attempt_at']);
      assert.equal(confirmation.status, 'pending');
      assert.equal(confirmation.attempts, 20);
      assert.equal(confirmation.last_error, 'CORE_CONFIRMATION_INVALID');
      assert.equal(confirmation.completed_at, null);
      assert.ok(new Date(confirmation.next_attempt_at) > new Date());
      terminalFailureBookingId = null;
      await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id })
        .update({ next_attempt_at: db.raw("clock_timestamp() - interval '1 second'") });
      const recovered = await reconcilePaymentConfirmation(
        paymentDatabase,
        app.locals.coreClient,
        payment.id,
      );
      assert.equal(recovered.data.confirmationStatus, 'completed');
      assert.equal(
        (await db('bookings').where({ id: terminalFailureBooking }).first()).status,
        'confirmed',
      );
      assert.equal(
        (await db('tickets').where({ booking_id: terminalFailureBooking })).length,
        1,
      );
    } finally {
      terminalFailureBookingId = null;
    }
  });

  await t.test('lost callback response replays the event without another Payment or Ticket', async () => {
    lostCoreResponseBookingId = lostResponseBooking;
    try {
      const response = await processPayment(lostResponseBooking);
      assert.equal(response.status, 503);
      assert.equal(
        (await db('bookings').where({ id: lostResponseBooking }).first()).status,
        'confirmed',
      );
      const payment = await db('payments')
        .where({ booking_id: lostResponseBooking })
        .first();
      await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id })
        .update({
          attempts: 19,
          next_attempt_at: db.raw("clock_timestamp() - interval '1 second'"),
        });
      await assert.rejects(
        () => reconcilePaymentConfirmation(paymentDatabase, app.locals.coreClient, payment.id),
        (error) => error.code === 'CORE_CONFIRMATION_UNAVAILABLE',
      );
      const pending = await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id })
        .first(['status', 'attempts']);
      assert.equal(pending.status, 'pending');
      assert.equal(pending.attempts, 20);
      assert.equal(payment.status, 'succeeded');
      assert.equal(
        (await db('payment_refunds').where({ payment_id: payment.id })).length,
        0,
      );
      assert.equal(
        (await db('tickets').where({ booking_id: lostResponseBooking })).length,
        1,
      );

      lostCoreResponseBookingId = null;
      await db('payment_confirmation_outbox')
        .where({ payment_id: payment.id, status: 'pending' })
        .update({ next_attempt_at: db.raw("clock_timestamp() - interval '1 second'") });
      const reconciled = await reconcilePaymentConfirmation(
        paymentDatabase,
        app.locals.coreClient,
        payment.id,
      );
      assert.equal(reconciled.data.confirmationStatus, 'completed');
      assert.equal(
        (await db('payments').where({ booking_id: lostResponseBooking })).length,
        1,
      );
      assert.equal(
        (await db('tickets').where({ booking_id: lostResponseBooking })).length,
        1,
      );
    } finally {
      lostCoreResponseBookingId = null;
    }
  });

  await t.test('same idempotency key sent concurrently creates one Payment and one Ticket', async () => {
    const key = randomUUID();
    const [first, second] = await Promise.all([
      processPayment(concurrentBooking, { key }),
      processPayment(concurrentBooking, { key }),
    ]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(first.body.data.paymentId, second.body.data.paymentId);
    assert.equal((await db('payments').where({ booking_id: concurrentBooking })).length, 1);
    assert.equal((await db('tickets').where({ booking_id: concurrentBooking })).length, 1);
  });

  await t.test('different idempotency keys cannot create concurrent attempts for one Booking', async () => {
    const [first, second] = await Promise.all([
      processPayment(concurrentDifferentKeyBooking, { key: randomUUID() }),
      processPayment(concurrentDifferentKeyBooking, { key: randomUUID() }),
    ]);
    assert.deepEqual(
      [first.status, second.status].sort((a, b) => a - b),
      [200, 409],
    );
    const rejected = first.status === 409 ? first : second;
    assert.ok(
      ['PAYMENT_ALREADY_PROCESSED', 'BOOKING_NOT_PENDING'].includes(
        rejected.body.error.code,
      ),
    );
    assert.equal(
      (await db('payments').where({ booking_id: concurrentDifferentKeyBooking })).length,
      1,
    );
    assert.equal(
      (await db('tickets').where({ booking_id: concurrentDifferentKeyBooking })).length,
      1,
    );
  });

  await t.test('idempotency key cannot be reused for a different booking', async () => {
    const key = randomUUID();
    assert.equal((await processPayment(keySourceBooking, { key })).status, 200);
    const otherBookingResponse = await processPayment(conflictingKeyBooking, { key });
    assert.equal(otherBookingResponse.status, 409);
    assert.equal(otherBookingResponse.body.error.code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await db('payments').where({ booking_id: conflictingKeyBooking })).length, 0);
  });

  await t.test('customer cannot pay a booking owned by another account', async () => {
    const response = await processPayment(successfulBooking, {
      key: randomUUID(),
      auth: bearer({ userId: otherCustomerId, role: 'customer' }),
    });
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'BOOKING_NOT_FOUND');
  });

  await t.test('a stale customer token is rejected after the live account role changes', async () => {
    await db('users').where({ id: customerId }).update({ role: 'admin' });
    let response;
    try {
      response = await processPayment(conflictingKeyBooking);
    } finally {
      await db('users').where({ id: customerId }).update({ role: 'customer' });
    }
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
    assert.equal((await db('payments').where({ booking_id: conflictingKeyBooking })).length, 0);
  });

  await t.test('a stale customer token is rejected after authorization version changes', async () => {
    await db('users').where({ id: customerId }).increment('authorization_version', 1);
    let response;
    try {
      response = await processPayment(conflictingKeyBooking);
      assert.equal(response.status, 401);
      assert.equal(response.body.error.code, 'UNAUTHORIZED');
      assert.equal((await db('payments').where({ booking_id: conflictingKeyBooking })).length, 0);
    } finally {
      await db('users').where({ id: customerId }).decrement('authorization_version', 1);
    }
  });

  await t.test('guest capability is booking-scoped and can process a guest booking', async () => {
    const token = createGuestCheckoutToken({
      bookingId: guestBooking,
      expiresAt: Date.now() + 10 * 60_000,
    }, guestSecret);
    const response = await processPayment(guestBooking, { auth: null, guestToken: token });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.status, 'succeeded');
    assert.equal(JSON.stringify(response.body).includes(token), false);

    const wrongBooking = await processPayment(conflictingKeyBooking, {
      auth: null,
      guestToken: token,
    });
    assert.equal(wrongBooking.status, 404);
    assert.equal(wrongBooking.body.error.code, 'BOOKING_NOT_FOUND');
  });

  await t.test('Guest and Customer cannot cross ownership in either direction (404, same as missing)', async () => {
    const customerOnGuest = await processPayment(guestBooking, {
      key: randomUUID(),
      auth: bearer({ userId: customerId, role: 'customer' }),
    });
    assert.equal(customerOnGuest.status, 404);
    assert.equal(customerOnGuest.body.error.code, 'BOOKING_NOT_FOUND');

    const guestOnCustomer = await processPayment(successfulBooking, {
      auth: null,
      guestToken: createGuestCheckoutToken({
        bookingId: successfulBooking,
        expiresAt: Date.now() + 10 * 60_000,
      }, guestSecret),
    });
    assert.equal(guestOnCustomer.status, 404);
    assert.equal(guestOnCustomer.body.error.code, 'BOOKING_NOT_FOUND');

    const readGuestBooking = await request(app)
      .get(`/api/v1/payments/${guestBooking}`)
      .set('Authorization', customerAuth);
    assert.equal(readGuestBooking.status, 404);
    assert.equal(readGuestBooking.body.error.code, 'BOOKING_NOT_FOUND');
  });

  await t.test('customer can read only an owned booking payment result', async () => {
    const owned = await request(app)
      .get(`/api/v1/payments/${successfulBooking}`)
      .set('Authorization', customerAuth);
    assert.equal(owned.status, 200);
    assert.equal(owned.body.data.bookingId, successfulBooking);

    const foreign = await request(app)
      .get(`/api/v1/payments/${successfulBooking}`)
      .set('Authorization', bearer({ userId: otherCustomerId, role: 'customer' }));
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error.code, 'BOOKING_NOT_FOUND');
  });
});
