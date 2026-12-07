import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import { checkInTicket } from '../../src/modules/ticket/ticket.checkin.service.js';
import { rotateTicketQrForAuthorizedBooking } from '../../src/modules/ticket/ticket.service.js';
import { createTicketLookupService, verifyCancellationChallenge } from '../../src/modules/ticket/ticket.lookup.service.js';
import {
  deliverCancellationNotification,
  processBookingCancellation,
  reconcileCancellationNotifications,
  reconcilePendingCancellations,
} from '../../src/modules/booking/booking.cancellation.service.js';
import { createPaymentRefundClient, PaymentRefundError } from '../../src/modules/booking/payment-refund.client.js';
import { createPaymentApp } from '../../src/payment-app.js';
import { testServiceIdentities } from '../helpers/service-identities.js';
import notificationClaimMigration from '../../db/migrations/20261207000100_c10_notification_claim.cjs';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 10 } });
const secret = `cancellation-${randomUUID()}-${randomUUID()}`;
const fixtures = [];

async function insert(table, values) {
  const [row] = await db(table).insert(values).returning('*');
  return row;
}

async function makeFixture({ guest = false, startsInMs = 4 * 60 * 60 * 1000 } = {}) {
  const customer = await insert('users', {
    email: `customer-${randomUUID()}@example.invalid`,
    password_hash: 'not-used',
    role: 'customer',
    email_verified: true,
  });
  const staff = await insert('users', {
    email: `staff-${randomUUID()}@example.invalid`,
    password_hash: 'not-used',
    role: 'staff',
    email_verified: true,
  });
  const cinema = await insert('cinemas', { name: `Cancel ${randomUUID()}`, address: 'QA' });
  const room = await insert('rooms', { cinema_id: cinema.id, name: 'Cancellation room' });
  await insert('staff_assignments', { user_id: staff.id, cinema_id: cinema.id, role: 'staff' });
  const seat = await insert('seats', { room_id: room.id, row_label: 'A', seat_number: 1 });
  const movie = await insert('movies', { title: 'Cancellation QA', duration_minutes: 100 });
  const startsAt = new Date(Date.now() + startsInMs);
  const showtime = await insert('showtimes', {
    movie_id: movie.id,
    room_id: room.id,
    starts_at: startsAt,
    ends_at: new Date(startsAt.getTime() + 100 * 60 * 1000),
    status: 'on_sale',
  });
  const showtimeSeat = await insert('showtime_seats', {
    showtime_id: showtime.id,
    seat_id: seat.id,
    status: 'sold',
  });
  const booking = await insert('bookings', {
    user_id: guest ? null : customer.id,
    guest_email: guest ? `guest-${randomUUID()}@example.invalid` : null,
    showtime_id: showtime.id,
    reference_code: `CANCEL-${randomUUID()}`,
    status: 'confirmed',
    total_amount_vnd: 85000,
  });
  const bookingSeat = await insert('booking_seats', {
    booking_id: booking.id,
    showtime_seat_id: showtimeSeat.id,
    unit_price_vnd: 85000,
  });
  const ticket = await insert('tickets', {
    booking_id: booking.id,
    booking_seat_id: bookingSeat.id,
    qr_token_hash: randomUUID(),
    status: 'valid',
  });
  const payment = await insert('payments', {
    booking_id: booking.id,
    amount_vnd: 85000,
    status: 'succeeded',
  });
  const fixture = {
    customer, staff, cinema, room, seat, movie, showtime,
    showtimeSeat, booking, bookingSeat, ticket, payment,
  };
  fixtures.push(fixture);
  return fixture;
}

async function cleanup() {
  for (const fixture of fixtures.reverse()) {
    const bookingId = fixture.booking.id;
    await db('ticket_checkins').whereIn('ticket_id', db('tickets').where({ booking_id: bookingId }).select('id')).del();
    await db('tickets').where({ booking_id: bookingId }).del();
    await db('booking_cancellation_intents').where({ booking_id: bookingId }).del();
    await db('payment_refunds').whereIn('payment_id', db('payments').where({ booking_id: bookingId }).select('id')).del();
    await db('payment_confirmation_outbox').whereIn('payment_id', db('payments').where({ booking_id: bookingId }).select('id')).del();
    await db('payments').where({ booking_id: bookingId }).del();
    await db('booking_seats').where({ booking_id: bookingId }).del();
    await db('bookings').where({ id: bookingId }).del();
    await db('showtime_seats').where({ id: fixture.showtimeSeat.id }).del();
    await db('showtimes').where({ id: fixture.showtime.id }).del();
    await db('movies').where({ id: fixture.movie.id }).del();
    await db('seats').where({ id: fixture.seat.id }).del();
    await db('staff_assignments').where({ user_id: fixture.staff.id }).del();
    await db('rooms').where({ id: fixture.room.id }).del();
    await db('cinemas').where({ id: fixture.cinema.id }).del();
    await db('users').whereIn('id', [fixture.customer.id, fixture.staff.id]).del();
  }
  await db.destroy();
}

function successClient(fixture, calls) {
  return {
    async refund(request) {
      calls.push(request);
      const refundedAt = new Date().toISOString();
      await db('payment_refunds').insert({
        payment_id: fixture.payment.id,
        refund_idempotency_key: request.idempotencyKey,
        status: 'succeeded',
        refund_reference: `QA_${fixture.payment.id}`,
        refunded_at: refundedAt,
      }).onConflict('refund_idempotency_key').ignore();
      await db('payments')
        .where({ id: fixture.payment.id })
        .update({ status: 'refunded', refunded_at: refundedAt });
      const refund = await db('payment_refunds')
        .where({ refund_idempotency_key: request.idempotencyKey })
        .first(['id']);
      return {
        refundId: refund.id,
        paymentId: fixture.payment.id,
        status: 'refunded',
        refundedAt,
      };
    },
  };
}

test('C-10 cancellation policy, idempotency and consistency', async (t) => {
  t.after(cleanup);

  await t.test('migration quarantines previously attempted pending notifications', async () => {
    const fixture = await makeFixture();
    await processBookingCancellation(db, successClient(fixture, []), {
      bookingId: fixture.booking.id,
      actor: { type: 'customer', userId: fixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    });
    const rollback = new Error('rollback migration test');
    await assert.rejects(() => db.transaction(async (trx) => {
      await notificationClaimMigration.down(trx);
      await trx('booking_cancellation_intents')
        .where({ booking_id: fixture.booking.id })
        .update({ notification_attempts: 1 });
      await notificationClaimMigration.up(trx);
      const intent = await trx('booking_cancellation_intents').where({ booking_id: fixture.booking.id }).first();
      assert.equal(intent.notification_status, 'unknown');
      await assert.rejects(
        () => notificationClaimMigration.down(trx),
        /Resolve cancellation notification outcomes/,
      );
      throw rollback;
    }), (error) => error === rollback);
  });

  await t.test('Customer ownership, 120-minute policy and checked-in guard', async () => {
    const foreign = await makeFixture();
    await assert.rejects(
      () => processBookingCancellation(db, successClient(foreign, []), {
        bookingId: foreign.booking.id,
        actor: { type: 'customer', userId: randomUUID() },
        guestAccess: {},
        ticketLookupSecret: secret,
      }),
      (error) => error.code === 'INVALID_BOOKING_ACCESS',
    );

    const tooClose = await makeFixture({ startsInMs: 119 * 60 * 1000 });
    await assert.rejects(
      () => processBookingCancellation(db, successClient(tooClose, []), {
        bookingId: tooClose.booking.id,
        actor: { type: 'customer', userId: tooClose.customer.id },
        guestAccess: {},
        ticketLookupSecret: secret,
      }),
      (error) => error.code === 'CANCELLATION_TOO_CLOSE',
    );
    assert.equal(await db('booking_cancellation_intents').where({ booking_id: tooClose.booking.id }).first(), undefined);

    const checkedIn = await makeFixture();
    await db('tickets').where({ id: checkedIn.ticket.id }).update({
      status: 'used',
      checked_in_at: new Date(),
    });
    await assert.rejects(
      () => processBookingCancellation(db, successClient(checkedIn, []), {
        bookingId: checkedIn.booking.id,
        actor: { type: 'customer', userId: checkedIn.customer.id },
        guestAccess: {},
        ticketLookupSecret: secret,
      }),
      (error) => error.code === 'TICKET_ALREADY_CHECKED_IN',
    );
  });

  await t.test('successful retry completes once and preserves Payment/Booking/Ticket/Seat consistency', async () => {
    const fixture = await makeFixture();
    const calls = [];
    const options = {
      bookingId: fixture.booking.id,
      actor: { type: 'customer', userId: fixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    };
    const first = await processBookingCancellation(db, successClient(fixture, calls), options);
    const retry = await processBookingCancellation(db, successClient(fixture, calls), options);
    assert.equal(first.httpStatus, 200);
    assert.equal(retry.httpStatus, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].idempotencyKey, `refund:${fixture.payment.id}`);
    assert.equal((await db('bookings').where({ id: fixture.booking.id }).first()).status, 'cancelled');
    assert.equal((await db('payments').where({ id: fixture.payment.id }).first()).status, 'refunded');
    assert.equal((await db('tickets').where({ id: fixture.ticket.id }).first()).status, 'cancelled');
    assert.equal((await db('showtime_seats').where({ id: fixture.showtimeSeat.id }).first()).status, 'available');
    const intent = await db('booking_cancellation_intents').where({ booking_id: fixture.booking.id }).first();
    assert.equal(intent.status, 'completed');
    assert.equal(await db('payment_refunds').where({ payment_id: fixture.payment.id }).count('* as count').then(([row]) => Number(row.count)), 1);
    const sent = [];
    const notifier = {
      configured: true,
      async sendCancellation(message) {
        sent.push(message);
      },
    };
    await reconcileCancellationNotifications(db, notifier, {
      bookingIds: [fixture.booking.id],
    });
    await reconcileCancellationNotifications(db, notifier, {
      bookingIds: [fixture.booking.id],
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].idempotencyKey, `cancellation:${intent.id}`);
    assert.equal(
      (await db('booking_cancellation_intents').where({ id: intent.id }).first()).notification_status,
      'sent',
    );
  });

  await t.test('concurrent request and worker claim only one SMTP delivery', async () => {
    const fixture = await makeFixture();
    const result = await processBookingCancellation(db, successClient(fixture, []), {
      bookingId: fixture.booking.id,
      actor: { type: 'customer', userId: fixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    });
    let release;
    let started;
    const sending = new Promise((resolve) => { started = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    let count = 0;
    const notifier = {
      configured: true,
      async sendCancellation() {
        count += 1;
        started();
        await wait;
      },
    };
    const first = deliverCancellationNotification(db, notifier, {
      ...result.notification,
      bookingId: fixture.booking.id,
    });
    await sending;
    assert.equal(await deliverCancellationNotification(db, notifier, {
      ...result.notification,
      bookingId: fixture.booking.id,
    }), false);
    const workerResult = await reconcileCancellationNotifications(db, notifier, {
      bookingIds: [fixture.booking.id],
    });
    assert.deepEqual(workerResult, []);
    assert.equal(count, 1);
    release();
    assert.equal(await first, true);
    const intent = await db('booking_cancellation_intents').where({ booking_id: fixture.booking.id }).first();
    assert.equal(intent.notification_status, 'sent');
    assert.equal(intent.notification_attempts, 1);
  });

  await t.test('an ambiguous SMTP outcome or interrupted claim is never blindly retried', async () => {
    const fixture = await makeFixture();
    const options = {
      bookingId: fixture.booking.id,
      actor: { type: 'customer', userId: fixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    };
    const result = await processBookingCancellation(db, successClient(fixture, []), options);
    let count = 0;
    const notifier = {
      configured: true,
      async sendCancellation() {
        count += 1;
        throw new Error('SMTP response lost');
      },
    };
    await assert.rejects(() => deliverCancellationNotification(db, notifier, {
      ...result.notification,
      bookingId: fixture.booking.id,
    }), /SMTP response lost/);
    let intent = await db('booking_cancellation_intents').where({ booking_id: fixture.booking.id }).first();
    assert.equal(intent.notification_status, 'unknown');
    assert.equal((await processBookingCancellation(db, successClient(fixture, []), options)).notificationDue, false);
    assert.deepEqual(await reconcileCancellationNotifications(db, notifier, { bookingIds: [fixture.booking.id] }), []);
    assert.equal(count, 1);

    await db('booking_cancellation_intents').where({ id: intent.id }).update({ notification_status: 'processing' });
    assert.equal((await processBookingCancellation(db, successClient(fixture, []), options)).notificationDue, false);
    assert.deepEqual(await reconcileCancellationNotifications(db, notifier, { bookingIds: [fixture.booking.id] }), []);
    intent = await db('booking_cancellation_intents').where({ id: intent.id }).first();
    assert.equal(intent.notification_status, 'processing');
    assert.equal(intent.notification_attempts, 1);
    assert.equal(count, 1);
  });

  await t.test('unknown outcome stays pending; definitive failure is terminal and check-in can reopen', async () => {
    const pendingFixture = await makeFixture();
    const pendingOptions = {
      bookingId: pendingFixture.booking.id,
      actor: { type: 'customer', userId: pendingFixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    };
    const unknownCalls = [];
    const unknownClient = {
      async refund(request) {
        unknownCalls.push(request);
        throw new PaymentRefundError('REFUND_OUTCOME_UNKNOWN', 'lost response');
      },
    };
    const first = await processBookingCancellation(db, unknownClient, pendingOptions);
    const retry = await processBookingCancellation(db, unknownClient, pendingOptions);
    assert.equal(first.httpStatus, 202);
    assert.equal(retry.httpStatus, 202);
    assert.equal(unknownCalls.length, 2);
    assert.equal(unknownCalls[0].idempotencyKey, unknownCalls[1].idempotencyKey);
    assert.equal((await db('booking_cancellation_intents').where({ booking_id: pendingFixture.booking.id }).first()).status, 'refund_pending');
    assert.equal((await db('bookings').where({ id: pendingFixture.booking.id }).first()).status, 'confirmed');
    await reconcilePendingCancellations(
      db,
      successClient(pendingFixture, []),
      { limit: 10, bookingIds: [pendingFixture.booking.id] },
    );
    assert.equal(
      (await db('bookings').where({ id: pendingFixture.booking.id }).first()).status,
      'cancelled',
    );

    const failedFixture = await makeFixture();
    const failedClient = {
      async refund() {
        throw new PaymentRefundError('REFUND_FAILED', 'declined', {
          status: 422,
          definitive: true,
        });
      },
    };
    await assert.rejects(
      () => processBookingCancellation(db, failedClient, {
        bookingId: failedFixture.booking.id,
        actor: { type: 'customer', userId: failedFixture.customer.id },
        guestAccess: {},
        ticketLookupSecret: secret,
      }),
      (error) => error.code === 'REFUND_FAILED',
    );
    assert.equal((await db('booking_cancellation_intents').where({ booking_id: failedFixture.booking.id }).first()).status, 'failed');
    const credential = await db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
      ticketId: failedFixture.ticket.id,
      verifiedBookingId: failedFixture.booking.id,
    }));
    const checkin = await checkInTicket(db, {
      userId: failedFixture.staff.id,
      role: 'staff',
      cinemaId: failedFixture.cinema.id,
    }, { ticketCode: credential.manualCode });
    assert.equal(checkin.status, 'used');
  });

  await t.test('C-10 recovers a lost authenticated Payment response without a second refund', async () => {
    const fixture = await makeFixture();
    const identities = testServiceIdentities();
    const internalApiKey = 'synthetic-c10-internal-api-key-at-least-32';
    const paymentApp = createPaymentApp({ database: db, internalApiKey });
    paymentApp.locals.serviceIdentity = identities.payment;
    const server = paymentApp.listen(0, '127.0.0.1');
    try {
      await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      const options = {
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        internalApiKey,
        serviceIdentity: identities.core,
      };
      const lostResponseClient = createPaymentRefundClient({
        ...options,
        async fetchImpl(...args) {
          const response = await globalThis.fetch(...args);
          await response.arrayBuffer();
          throw new Error('simulated lost response');
        },
      });
      const actor = { type: 'customer', userId: fixture.customer.id };
      const cancellation = {
        bookingId: fixture.booking.id, actor, guestAccess: {}, ticketLookupSecret: secret,
      };
      const credential = await db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
        ticketId: fixture.ticket.id, verifiedBookingId: fixture.booking.id,
      }));
      const first = await processBookingCancellation(db, lostResponseClient, cancellation);
      assert.equal(first.httpStatus, 202);
      assert.equal((await db('payments').where({ id: fixture.payment.id }).first()).status, 'refunded');
      assert.equal((await db('bookings').where({ id: fixture.booking.id }).first()).status, 'confirmed');
      assert.equal((await db('tickets').where({ id: fixture.ticket.id }).first()).status, 'valid');
      assert.equal((await db('showtime_seats').where({ id: fixture.showtimeSeat.id }).first()).status, 'sold');
      await assert.rejects(() => checkInTicket(db, {
        userId: fixture.staff.id, role: 'staff', cinemaId: fixture.cinema.id,
      }, { ticketCode: credential.manualCode }), (error) => error.code === 'CANCELLATION_IN_PROGRESS');

      const recovered = await processBookingCancellation(db, createPaymentRefundClient(options), cancellation);
      assert.equal(recovered.httpStatus, 200);
      const replay = await processBookingCancellation(db, createPaymentRefundClient(options), cancellation);
      assert.equal(replay.httpStatus, 200);
      const refunds = await db('payment_refunds').where({ payment_id: fixture.payment.id });
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].refund_idempotency_key, `refund:${fixture.payment.id}`);
      assert.equal((await db('bookings').where({ id: fixture.booking.id }).first()).status, 'cancelled');
      assert.equal((await db('tickets').where({ id: fixture.ticket.id }).first()).status, 'cancelled');
      assert.equal((await db('showtime_seats').where({ id: fixture.showtimeSeat.id }).first()).status, 'available');
    } finally {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
  });

  await t.test('Guest OTP must be valid, single-use and bound to its booking', async () => {
    const fixture = await makeFixture({ guest: true });
    const code = '123456';
    const lookupId = randomUUID();
    await db('ticket_lookup_challenges').insert({
      id: lookupId,
      booking_id: fixture.booking.id,
      delivery_email: fixture.booking.guest_email,
      otp_hash: createHmac('sha256', secret).update(`${lookupId}:${code}`).digest('hex'),
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
    });
    await assert.rejects(
      () => processBookingCancellation(db, successClient(fixture, []), {
        bookingId: fixture.booking.id,
        actor: { type: 'guest' },
        guestAccess: { lookupId, code: '000000' },
        ip: `guest-wrong-${randomUUID()}`,
        ticketLookupSecret: secret,
      }),
      (error) => error.code === 'INVALID_OR_EXPIRED_CODE',
    );
    assert.equal((await db('ticket_lookup_challenges').where({ id: lookupId }).first()).attempts, 1);
    const calls = [];
    const completed = await processBookingCancellation(db, successClient(fixture, calls), {
      bookingId: fixture.booking.id,
      actor: { type: 'guest' },
      guestAccess: { lookupId, code },
      ip: `guest-correct-${randomUUID()}`,
      ticketLookupSecret: secret,
    });
    assert.equal(completed.httpStatus, 200);
    assert.ok((await db('ticket_lookup_challenges').where({ id: lookupId }).first()).used_at);
    assert.equal(calls.length, 1);
    const replay = await processBookingCancellation(db, successClient(fixture, calls), {
      bookingId: fixture.booking.id,
      actor: { type: 'guest' },
      guestAccess: { lookupId, code },
      ip: `guest-replay-${randomUUID()}`,
      ticketLookupSecret: secret,
    });
    assert.equal(replay.httpStatus, 200);
    assert.equal(calls.length, 1);
    const intent = await db('booking_cancellation_intents').where({ booking_id: fixture.booking.id }).first();
    assert.equal(await db.transaction((trx) => verifyCancellationChallenge(trx, {
      lookupId, code, bookingId: fixture.booking.id, guestEmail: fixture.booking.guest_email,
      secret, cancellationIntentId: randomUUID(),
    })), false);
    await db('ticket_lookup_challenges').where({ id: lookupId }).update({ expires_at: new Date(Date.now() - 1000) });
    await assert.rejects(() => processBookingCancellation(db, successClient(fixture, calls), {
      bookingId: fixture.booking.id, actor: { type: 'guest' }, guestAccess: { lookupId, code },
      ip: `guest-expired-${randomUUID()}`, ticketLookupSecret: secret,
    }), (error) => error.code === 'INVALID_OR_EXPIRED_CODE');
    let newCode;
    const lookup = createTicketLookupService(db, {
      secret,
      mailer: { configured: true, async sendOtp(message) { newCode = message.code; } },
    });
    const lookupInput = {
      referenceCode: fixture.booking.reference_code,
      email: fixture.booking.guest_email,
    };
    const forTicketLookup = await lookup.request(lookupInput, `guest-fresh-${randomUUID()}`);
    await assert.rejects(() => lookup.verify({ lookupId: forTicketLookup.lookupId, code: newCode }, `guest-verify-${randomUUID()}`),
      (error) => error.code === 'INVALID_OR_EXPIRED_CODE');
    const fresh = await lookup.request(lookupInput, `guest-fresh-${randomUUID()}`);
    assert.ok(newCode);
    const recovered = await processBookingCancellation(db, successClient(fixture, calls), {
      bookingId: fixture.booking.id, actor: { type: 'guest' },
      guestAccess: { lookupId: fresh.lookupId, code: newCode },
      ip: `guest-recovered-${randomUUID()}`, ticketLookupSecret: secret,
    });
    assert.equal(recovered.httpStatus, 200);
    assert.equal((await db('ticket_lookup_challenges').where({ id: fresh.lookupId }).first()).cancellation_intent_id, intent.id);
    assert.equal(calls.length, 1);
  });

  await t.test('Guest can recover a pending intent with a fresh OTP after expiry', async () => {
    const fixture = await makeFixture({ guest: true });
    const code = '123456';
    const lookupId = randomUUID();
    await db('ticket_lookup_challenges').insert({
      id: lookupId, booking_id: fixture.booking.id, delivery_email: fixture.booking.guest_email,
      otp_hash: createHmac('sha256', secret).update(`${lookupId}:${code}`).digest('hex'),
      expires_at: new Date(Date.now() + 60_000),
    });
    const options = {
      bookingId: fixture.booking.id, actor: { type: 'guest' }, guestAccess: { lookupId, code },
      ip: `guest-pending-${randomUUID()}`, ticketLookupSecret: secret,
    };
    const pending = await processBookingCancellation(db, { async refund() { return { status: 'pending' }; } }, options);
    assert.equal(pending.httpStatus, 202);
    await db('ticket_lookup_challenges').where({ id: lookupId }).update({ expires_at: new Date(Date.now() - 1000) });
    await assert.rejects(() => processBookingCancellation(db, successClient(fixture, []), options),
      (error) => error.code === 'INVALID_OR_EXPIRED_CODE');
    let newCode;
    const lookup = createTicketLookupService(db, {
      secret, mailer: { configured: true, async sendOtp(message) { newCode = message.code; } },
    });
    const fresh = await lookup.request({
      referenceCode: fixture.booking.reference_code, email: fixture.booking.guest_email,
    }, `guest-resend-${randomUUID()}`);
    const recovered = await processBookingCancellation(db, successClient(fixture, []), {
      ...options, guestAccess: { lookupId: fresh.lookupId, code: newCode },
    });
    assert.equal(recovered.httpStatus, 200);
  });

  await t.test('recovery isolates failed intents and schedules retries fairly', async () => {
    const fixtures = [await makeFixture(), await makeFixture(), await makeFixture()];
    const pending = { async refund() { return { status: 'pending' }; } };
    for (const fixture of fixtures) {
      await processBookingCancellation(db, pending, {
        bookingId: fixture.booking.id, actor: { type: 'customer', userId: fixture.customer.id },
        guestAccess: {}, ticketLookupSecret: secret,
      });
    }
    for (const [index, fixture] of fixtures.entries()) {
      await db('booking_cancellation_intents').where({ booking_id: fixture.booking.id })
        .update({ created_at: new Date(Date.now() - (fixtures.length - index) * 60_000) });
    }
    await db('tickets').where({ id: fixtures[0].ticket.id }).del();
    const client = {
      async refund(request) {
        const fixture = fixtures.find((item) => item.booking.id === request.bookingId);
        return successClient(fixture, []).refund(request);
      },
    };
    const bookingIds = fixtures.map((fixture) => fixture.booking.id);
    const first = await reconcilePendingCancellations(db, client, { limit: 2, bookingIds });
    assert.equal(first.length, 1);
    assert.equal((await db('bookings').where({ id: fixtures[1].booking.id }).first()).status, 'cancelled');
    const blocked = await db('booking_cancellation_intents').where({ booking_id: fixtures[0].booking.id }).first();
    assert.equal(blocked.refund_reconcile_attempts, 1);
    assert.ok(new Date(blocked.refund_reconcile_after).getTime() > Date.now());
    await reconcilePendingCancellations(db, client, { limit: 1, bookingIds });
    assert.equal((await db('bookings').where({ id: fixtures[2].booking.id }).first()).status, 'cancelled');
    assert.equal((await db('booking_cancellation_intents').where({ id: blocked.id }).first()).refund_reconcile_attempts, 1);
    await db('booking_cancellation_intents').where({ id: blocked.id })
      .update({ refund_reconcile_after: new Date(Date.now() - 1000), refund_reconcile_attempts: 20 });
    await reconcilePendingCancellations(db, client, { limit: 1, bookingIds });
    const retried = await db('booking_cancellation_intents').where({ id: blocked.id }).first();
    const delay = new Date(retried.refund_reconcile_after).getTime() - Date.now();
    assert.equal(retried.refund_reconcile_attempts, 21);
    assert.ok(delay > 295_000 && delay <= 300_000);
  });

  await t.test('notification recovery continues after an individual delivery failure', async () => {
    const first = await makeFixture();
    const second = await makeFixture();
    for (const fixture of [first, second]) {
      await processBookingCancellation(db, successClient(fixture, []), {
        bookingId: fixture.booking.id, actor: { type: 'customer', userId: fixture.customer.id },
        guestAccess: {}, ticketLookupSecret: secret,
      });
    }
    await db('booking_cancellation_intents').where({ booking_id: first.booking.id })
      .update({ completed_at: new Date(Date.now() - 60_000) });
    const notifier = {
      configured: true,
      async sendCancellation(message) {
        if (message.bookingId === first.booking.id) throw new Error('ambiguous');
      },
    };
    const sent = await reconcileCancellationNotifications(db, notifier, { bookingIds: [first.booking.id, second.booking.id] });
    const firstIntent = await db('booking_cancellation_intents').where({ booking_id: first.booking.id }).first();
    const secondIntent = await db('booking_cancellation_intents').where({ booking_id: second.booking.id }).first();
    assert.equal(firstIntent.notification_status, 'unknown');
    assert.equal(secondIntent.notification_status, 'sent');
    assert.deepEqual(sent, [secondIntent.id]);
  });

  await t.test('Cancellation and check-in concurrency have exactly one winner', async () => {
    const fixture = await makeFixture();
    const credential = await db.transaction((trx) => rotateTicketQrForAuthorizedBooking(trx, {
      ticketId: fixture.ticket.id,
      verifiedBookingId: fixture.booking.id,
    }));
    const cancellation = processBookingCancellation(db, successClient(fixture, []), {
      bookingId: fixture.booking.id,
      actor: { type: 'customer', userId: fixture.customer.id },
      guestAccess: {},
      ticketLookupSecret: secret,
    });
    const checkin = checkInTicket(db, {
      userId: fixture.staff.id,
      role: 'staff',
      cinemaId: fixture.cinema.id,
    }, { ticketCode: credential.manualCode });
    const results = await Promise.allSettled([cancellation, checkin]);
    const cancellationWon = results[0].status === 'fulfilled';
    if (cancellationWon) {
      assert.equal(results[0].value.httpStatus, 200);
      assert.equal(results[1].status, 'rejected');
      assert.ok([
        'CANCELLATION_IN_PROGRESS',
        'TICKET_NOT_VALID',
      ].includes(results[1].reason.code));
    } else {
      assert.equal(results[0].reason.code, 'TICKET_ALREADY_CHECKED_IN');
      assert.equal(results[1].status, 'fulfilled');
    }
    const ticket = await db('tickets').where({ id: fixture.ticket.id }).first();
    assert.ok(['cancelled', 'used'].includes(ticket.status));
  });
});
