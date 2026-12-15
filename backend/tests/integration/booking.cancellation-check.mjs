import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import knex from 'knex';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import {
  createCancellationProcessor,
  deliverCancellationNotification,
  reconcileCancellationNotifications,
  reconcilePendingCancellations,
} from '../../src/modules/booking/booking.cancellation.service.js';
import { createNotificationClient, NotificationClientError } from '../../src/modules/notification/notification-client.js';
import { createBusinessNotificationAdapters } from '../../src/modules/notification/business-notification.js';
import { createCancellationNotifier } from '../../src/modules/notification/cancellation.notifier.js';
import { createNotificationReceiptStore } from '../../src/modules/notification/notification-receipts.js';
import { createDeliveryTransport } from '../../src/modules/notification/delivery-transport.js';
import { createNotificationApp } from '../../src/notification-app.js';
import { createNotificationSender, createNotificationVerifier } from '../../src/security/service-token.js';
import { createPaymentRefundClient, PaymentRefundError } from '../../src/modules/booking/payment-refund.client.js';
import { createPaymentCancellationClient } from '../../src/modules/booking/payment-cancellation.client.js';
import { BookingRepository } from '../../src/modules/booking/booking.repository.js';
import { BookingService } from '../../src/modules/booking/booking.service.js';
import { inspectCancellationCutover } from '../../src/modules/booking/cancellation-cutover.js';
import { createPaymentApp } from '../../src/payment-app.js';
import { testServiceIdentities } from '../helpers/service-identities.js';
import { openD12RuntimePool } from '../helpers/d12-role-pools.js';
import { createTicketLookupService } from '../../src/modules/ticket/ticket.lookup.service.js';
import { checkInTicket } from '../../src/modules/ticket/ticket.checkin.service.js';
import { assertBookingAllowsCheckin } from '../../src/modules/ticket/ticket.service.js';
import { BookingError } from '../../src/modules/booking/booking.service.js';
import { assertDatabase, cleanupFixtures, makeFixtures } from '../../scripts/d07-fixtures.mjs';
import notificationRecoveryMigration from '../../db/migrations/20261210000100_c10_notification_recovery.cjs';
import guestRecoveryMigration from '../../db/migrations/20261210000200_c10_guest_challenge_recovery.cjs';
import reservationFoundationMigration from '../../db/migrations/20261210000300_c10_payment_reservation_foundation.cjs';
import ownedBindingGuardMigration from '../../db/migrations/20261210000600_c10_owned_binding_guard.cjs';

const connection = process.env.TEST_DATABASE_URL;
if (connection) assertDatabase(connection, ['/cinema_test']);
else throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 8 } });
const lookupSecret = 'c10-integration-lookup-secret-at-least-32-bytes';

async function fixture({ customer = false, checkedIn = false } = {}) {
  const data = await makeFixtures(db);
  const bookingId = data.bookings[1];
  const startsAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  await db('showtimes')
    .where({ id: data.showtimes[1] })
    .update({ starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 100 * 60 * 1000) });
  if (customer) {
    await db('bookings').where({ id: bookingId }).update({
      user_id: data.customer.userId,
      guest_email: null,
    });
  }
  if (checkedIn) {
    await db('tickets').where({ id: data.ticketsB[0].ticketId }).update({
      status: 'used',
      checked_in_at: db.fn.now(),
    });
  }
  const [payment] = await db('payments').insert({
    booking_id: bookingId,
    amount_vnd: 85000,
    status: 'succeeded',
  }).returning('*');
  return { ...data, bookingId, payment };
}

async function cleanup(data) {
  if (!data) return;
  await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).del();
  await db('payment_refunds').where({ payment_id: data.payment.id }).del();
  await db('payments').where({ id: data.payment.id }).del();
  await cleanupFixtures(db, data);
}

function confirmedRefund(data) {
  let calls = 0;
  return {
    client: {
      async refund() {
        calls += 1;
        const refundedAt = new Date();
        await db('payments').where({ id: data.payment.id }).update({
          status: 'refunded',
          refunded_at: refundedAt,
        });
        return {
          status: 'refunded',
          refundId: randomUUID(),
          paymentId: data.payment.id,
          refundedAt: refundedAt.toISOString(),
        };
      },
    },
    calls: () => calls,
  };
}

async function realCancellationNotification(t) {
  const url = new URL(process.env.D12_NOTIFICATION_TEST_URL);
  assert.ok(url.protocol === 'postgres:' && url.hostname === '127.0.0.1'
    && url.pathname === '/cinema_notification_test' && url.username === 'notification_test'
    && !url.search && !url.hash, 'Separate isolated Notification database required');
  const smtpPort = Number(process.env.MAILPIT_SMTP_PORT);
  const httpPort = Number(process.env.MAILPIT_HTTP_PORT);
  assert.ok([smtpPort, httpPort].every((port) => Number.isInteger(port) && port > 0 && port <= 65535));
  const notificationDb = knex({ client: 'pg', connection: url.href, pool: { min: 0, max: 4 } });
  t.after(() => notificationDb.destroy());
  const tables = await notificationDb.raw("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'");
  assert.equal(tables.rows[0].n, 0, 'Notification test database must be empty');
  await notificationDb.raw(await readFile(new URL('../../../deploy/notification/init.sql', import.meta.url), 'utf8'));
  const transport = createDeliveryTransport({
    NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort),
    SMTP_FROM: 'sandbox@example.invalid', SMTP_SECURE: 'false',
  }, nodemailer.createTransport);
  t.after(() => transport.close());
  const mailbox = async () => {
    const response = await fetch(`http://127.0.0.1:${httpPort}/api/v1/messages`, { signal: AbortSignal.timeout(3000) });
    assert.ok(response.ok, 'Mailpit API must be available');
    return (await response.json()).messages ?? [];
  };
  let ready = false;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      await transport.verify();
      await mailbox();
      ready = true;
      break;
    } catch {
      await sleep(1000);
    }
  }
  assert.ok(ready, 'Mailpit must be ready');
  assert.equal((await mailbox()).length, 0, 'Mailpit must be isolated and empty');
  const keys = generateKeyPairSync('ed25519');
  const apiKey = `${randomUUID()}${randomUUID()}`;
  const hmacSecret = `${randomUUID()}${randomUUID()}`;
  const receiptSecret = `${randomUUID()}${randomUUID()}`;
  const app = createNotificationApp({
    identity: createNotificationVerifier(keys.publicKey), apiKey, hmacSecret,
    store: createNotificationReceiptStore(notificationDb, receiptSecret),
    transport, toPng: QRCode.toBuffer,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));
  await once(server, 'listening');
  const client = createNotificationClient({
    baseUrl: `http://127.0.0.1:${server.address().port}`, apiKey, hmacSecret,
    identity: createNotificationSender(keys.privateKey),
  });
  return {
    notifier: createCancellationNotifier({ businessNotifications: createBusinessNotificationAdapters(client) }),
    notificationDb,
    mailbox,
  };
}

test('C-10 PostgreSQL cancellation and refund consistency', async (t) => {
  t.after(() => db.destroy());
  await t.test('Payment-owned cancellation uses signed reservation and authoritative refund', async (t) => {
    const data = await fixture({ customer: true });
    const additionalFixtures = [];
    const challengeIds = [];
    const identities = testServiceIdentities();
    const apiKey = 'c10-test-internal-api-key-at-least-32-bytes';
    const hmacSecret = 'c10-test-internal-hmac-secret-at-least-32-bytes';
    let coreRestricted;
    let paymentRestricted;
    let server;
    let legacyServer;
    try {
      coreRestricted = await openD12RuntimePool(connection, 'core');
      paymentRestricted = await openD12RuntimePool(connection, 'payment');
      const coreDatabase = coreRestricted || db;
      const paymentApp = createPaymentApp({
        database: paymentRestricted || db,
        internalApiKey: apiKey,
        internalHmacSecret: hmacSecret,
        c10PaymentOwnershipEnabled: true,
      });
      paymentApp.locals.serviceIdentity = identities.payment;
      server = paymentApp.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const legacyApp = createPaymentApp({
        database: paymentRestricted || db, internalApiKey: apiKey, internalHmacSecret: hmacSecret,
        c10PaymentOwnershipEnabled: false,
      });
      legacyApp.locals.serviceIdentity = identities.payment;
      legacyServer = legacyApp.listen(0, '127.0.0.1');
      await once(legacyServer, 'listening');
      const legacyClient = createPaymentRefundClient({
        baseUrl: `http://127.0.0.1:${legacyServer.address().port}`,
        internalApiKey: apiKey, serviceIdentity: identities.core,
      });
      await db('payment_confirmation_outbox').insert({
        payment_id: data.payment.id,
        event_id: randomUUID(),
        payload: { bookingId: data.bookingId, paymentId: data.payment.id, status: 'succeeded' },
        status: 'completed',
      });
      const client = createPaymentCancellationClient({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        internalApiKey: apiKey, internalHmacSecret: hmacSecret, serviceIdentity: identities.core,
      });
      const deliveries = [];
      const notification = process.env.D12_C10_ONLY === '1' ? await realCancellationNotification(t) : null;
      const cancel = createCancellationProcessor(coreDatabase, client, {
        notifier: { configured: true, transport: 'rest', async sendCancellation(payload, intentId) {
          deliveries.push(payload);
          if (notification) await notification.notifier.sendCancellation(payload, intentId);
        } },
      });
      const result = await cancel({ bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } });
      assert.equal(result.httpStatus, 200);
      assert.equal((await db('bookings').where({ id: data.bookingId }).first('status')).status, 'cancelled');
      const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
      assert.equal(intent.status, 'completed');
      assert.equal(intent.payment_owned, true);
      assert.equal(intent.authoritative_amount_vnd, 85000);
      assert.ok(intent.reservation_version);
      assert.equal((await db('payment_refunds').where({ payment_id: data.payment.id })).length, 1);
      assert.equal(deliveries.length, 1);
      assert.equal(deliveries[0].refundAmountVnd, 85000);
      const replay = await cancel({ bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } });
      assert.equal(replay.httpStatus, 200);
      assert.equal(replay.data.refundedAt, result.data.refundedAt);
      assert.equal(deliveries.length, 1);
      let legacyNotifications = 0;
      const legacyNotifier = {
        configured: true, transport: 'rest',
        async sendCancellation() { legacyNotifications += 1; },
      };
      await db('booking_cancellation_intents').where({ id: intent.id }).update({ notification_status: 'pending' });
      assert.equal(await deliverCancellationNotification(db, legacyNotifier, intent.id, { allowLegacyPaymentRead: true }), false);
      const previousFlag = process.env.C10_PAYMENT_OWNERSHIP_ENABLED;
      process.env.C10_PAYMENT_OWNERSHIP_ENABLED = 'false';
      try {
        await reconcileCancellationNotifications(db, legacyNotifier);
      } finally {
        if (previousFlag === undefined) delete process.env.C10_PAYMENT_OWNERSHIP_ENABLED;
        else process.env.C10_PAYMENT_OWNERSHIP_ENABLED = previousFlag;
      }
      assert.equal(legacyNotifications, 0);
      assert.equal((await db('booking_cancellation_intents').where({ id: intent.id }).first('notification_status')).notification_status, 'pending');
      await db('booking_cancellation_intents').where({ id: intent.id }).update({ notification_status: 'sent' });
      if (notification) {
        assert.equal(intent.notification_status, 'sent');
        const receipts = await notification.notificationDb('notification_receipts').where({ event_id: intent.id });
        assert.equal(receipts.length, 1);
        assert.equal(receipts[0].status, 'sent');
        let messages = [];
        for (let attempt = 0; attempt < 25; attempt += 1) {
          messages = await notification.mailbox();
          if (messages.length) break;
          await sleep(200);
        }
        assert.equal(messages.length, 1);
        assert.equal(messages[0].To[0].Address, data.customer.email);
      }
      for (const phase of ['cancellation-reservations', 'cancellation-refunds']) {
        const interrupted = await fixture({ customer: true });
        additionalFixtures.push(interrupted);
        await db('payment_confirmation_outbox').insert({
          payment_id: interrupted.payment.id,
          event_id: randomUUID(),
          payload: { bookingId: interrupted.bookingId, paymentId: interrupted.payment.id, status: 'succeeded' },
          status: 'completed',
        });
        let lost = false;
        const interruptedClient = createPaymentCancellationClient({
          baseUrl: `http://127.0.0.1:${server.address().port}`,
          internalApiKey: apiKey, internalHmacSecret: hmacSecret, serviceIdentity: identities.core,
          async fetchImpl(url, options) {
            const response = await fetch(url, options);
            if (!lost && url.endsWith(phase)) {
              assert.equal(response.status, 200);
              lost = true;
              throw new Error('Synthetic lost response');
            }
            return response;
          },
        });
        const interruptedCancel = createCancellationProcessor(coreDatabase, interruptedClient, { notifier: notification?.notifier });
        await assert.rejects(() => interruptedCancel({
          bookingId: interrupted.bookingId, actor: { type: 'customer', userId: randomUUID() },
        }), (error) => error.code === 'BOOKING_NOT_FOUND');
        const pending = await interruptedCancel({
          bookingId: interrupted.bookingId, actor: { type: 'customer', userId: interrupted.customer.userId },
        });
        assert.equal(pending.httpStatus, 202);
        assert.equal(lost, true);
        if (notification) assert.equal((await notification.mailbox()).length, 1, 'No cancellation mail while Payment outcome is pending');
        assert.equal((await db('bookings').where({ id: interrupted.bookingId }).first('status')).status, 'confirmed');
        const detailService = new BookingService(new BookingRepository(db));
        const interruptedRef = (await db('bookings').where({ id: interrupted.bookingId }).first('reference_code')).reference_code;
        const ownerActor = { role: 'customer', userId: interrupted.customer.userId };
        const pendingDetail = await detailService.getCustomerBooking(interruptedRef, ownerActor);
        assert.equal(pendingDetail.data.status, 'confirmed');
        assert.ok(
          ['preparing', 'refund_pending'].includes(pendingDetail.data.cancellation?.status),
          'a 202 keeps the intent in a pending state the detail API reports',
        );
        await assert.rejects(
          () => detailService.getCustomerBooking(interruptedRef, { role: 'customer', userId: randomUUID() }),
          (error) => error.status === 404 && error.code === 'BOOKING_NOT_FOUND',
        );
        let legacyCalls = 0;
        const observedLegacyClient = {
          async refund(input) { legacyCalls += 1; return legacyClient.refund(input); },
        };
        await assert.rejects(() => createCancellationProcessor(db, observedLegacyClient)({
          bookingId: interrupted.bookingId, actor: { type: 'customer', userId: interrupted.customer.userId },
        }), (error) => error.code === 'CANCELLATION_UNAVAILABLE');
        assert.deepEqual(await reconcilePendingCancellations(db, observedLegacyClient), { reconciled: 0 });
        assert.equal(legacyCalls, 0);
        await assert.rejects(() => legacyClient.refund({
          bookingId: interrupted.bookingId, paymentId: interrupted.payment.id,
          amountVnd: 85000, idempotencyKey: `refund:${interrupted.payment.id}`,
        }), (error) => error.code === 'CANCELLATION_RESERVATION_REQUIRED');
        await assert.rejects(
          () => coreDatabase.transaction((trx) => assertBookingAllowsCheckin(trx, interrupted.bookingId)),
          (error) => error.code === 'CANCELLATION_IN_PROGRESS',
        );
        await db('showtimes').where({ id: interrupted.showtimes[1] }).update({ starts_at: new Date(Date.now() + 60000) });
        await db('booking_cancellation_intents').where({ booking_id: interrupted.bookingId })
          .update({ refund_reconcile_after: null });
        const recoveries = await Promise.all([
          reconcilePendingCancellations(coreDatabase, interruptedClient),
          reconcilePendingCancellations(coreDatabase, interruptedClient),
        ]);
        assert.equal(recoveries.reduce((sum, recovery) => sum + recovery.reconciled, 0), 1);
        assert.equal((await db('bookings').where({ id: interrupted.bookingId }).first('status')).status, 'cancelled');
        assert.equal((await db('payment_refunds').where({ payment_id: interrupted.payment.id })).length, 1);
        const recoveredDetail = await detailService.getCustomerBooking(interruptedRef, ownerActor);
        assert.equal(recoveredDetail.data.status, 'cancelled');
        assert.deepEqual(recoveredDetail.data.cancellation, { status: 'completed' });
        await assert.rejects(() => createCancellationProcessor(db, observedLegacyClient)({
          bookingId: interrupted.bookingId, actor: { type: 'customer', userId: interrupted.customer.userId },
        }), (error) => error.code === 'CANCELLATION_UNAVAILABLE');
        assert.equal(legacyCalls, 0);
        await assert.rejects(() => legacyClient.refund({
          bookingId: interrupted.bookingId, paymentId: interrupted.payment.id,
          amountVnd: 85000, idempotencyKey: `refund:${interrupted.payment.id}`,
        }), (error) => error.code === 'CANCELLATION_RESERVATION_REQUIRED');
      }
      const guest = await fixture();
      additionalFixtures.push(guest);
      const lookupId = randomUUID();
      challengeIds.push(lookupId);
      await db('ticket_lookup_challenges').insert({
        id: lookupId, booking_id: guest.bookingId, delivery_email: 'd07-guest@example.test',
        otp_hash: createHmac('sha256', lookupSecret).update(`${lookupId}:123456`).digest('hex'),
        expires_at: new Date(Date.now() + 600000),
      });
      await db('payment_confirmation_outbox').insert({
        payment_id: guest.payment.id, event_id: randomUUID(),
        payload: { bookingId: guest.bookingId, paymentId: guest.payment.id, status: 'succeeded' },
        status: 'completed',
      });
      let guestAttempts = 0;
      const guestNotifier = notification ? {
        configured: true,
        transport: 'rest',
        async sendCancellation(payload, intentId) {
          guestAttempts += 1;
          await notification.notifier.sendCancellation(payload, intentId);
          if (guestAttempts === 1) throw new NotificationClientError('NOTIFICATION_DELIVERY_UNCONFIRMED');
        },
      } : undefined;
      const guestCancel = createCancellationProcessor(coreDatabase, client, { lookupSecret, notifier: guestNotifier });
      const guestInput = {
        bookingId: guest.bookingId, actor: { type: 'guest' },
        guestAccess: { lookupId, code: '654321' }, requestIp: '192.0.2.31',
      };
      await assert.rejects(() => guestCancel(guestInput), (error) => error.code === 'INVALID_OR_EXPIRED_CODE');
      if (notification) {
        assert.equal(guestAttempts, 0);
        assert.equal((await notification.mailbox()).length, 1, 'Wrong guest OTP must not send cancellation mail');
        assert.equal((await db('booking_cancellation_intents').where({ booking_id: guest.bookingId })).length, 0);
      }
      guestInput.guestAccess.code = '123456';
      assert.equal((await guestCancel(guestInput)).httpStatus, 200);
      const challenge = await db('ticket_lookup_challenges').where({ id: lookupId }).first();
      assert.ok(challenge.used_at);
      assert.ok(challenge.cancellation_intent_id);
      if (notification) {
        const guestIntent = await db('booking_cancellation_intents').where({ id: challenge.cancellation_intent_id }).first();
        assert.equal(guestIntent.status, 'completed');
        assert.equal(guestIntent.notification_status, 'unknown');
        assert.equal(guestIntent.notification_attempts, 1);
        assert.ok(guestIntent.notification_reconcile_after);
        assert.equal((await db('payment_refunds').where({ payment_id: guest.payment.id })).length, 1);
        const expectedEmail = (await db('bookings').where({ id: guest.bookingId }).first('guest_email')).guest_email;
        const receipts = await notification.notificationDb('notification_receipts').where({ event_id: guestIntent.id });
        assert.equal(receipts.length, 1);
        assert.equal(receipts[0].status, 'sent');
        let messages = [];
        for (let attempt = 0; attempt < 25; attempt += 1) {
          messages = await notification.mailbox();
          if (messages.length >= 2) break;
          await sleep(200);
        }
        assert.equal(messages.length, 2);
        assert.equal(messages.filter((message) => message.To[0].Address.toLowerCase() === expectedEmail.toLowerCase()).length, 1);
        assert.equal(await deliverCancellationNotification(coreDatabase, guestNotifier, guestIntent.id, { allowLegacyPaymentRead: false }), false);
        await db('booking_cancellation_intents').where({ id: guestIntent.id })
          .update({ notification_reconcile_after: new Date(Date.now() - 1000) });
        const deliveries = await Promise.all([
          deliverCancellationNotification(coreDatabase, guestNotifier, guestIntent.id, { allowLegacyPaymentRead: false }),
          deliverCancellationNotification(coreDatabase, guestNotifier, guestIntent.id, { allowLegacyPaymentRead: false }),
        ]);
        assert.equal(deliveries.filter(Boolean).length, 1);
        assert.equal(guestAttempts, 2);
        const recovered = await db('booking_cancellation_intents').where({ id: guestIntent.id }).first();
        assert.equal(recovered.notification_status, 'sent');
        assert.equal(recovered.notification_attempts, 2);
        assert.equal(recovered.notification_claim_token, null);
        assert.equal(recovered.notification_reconcile_after, null);
        const recoveredReceipts = await notification.notificationDb('notification_receipts').where({ event_id: guestIntent.id });
        assert.equal(recoveredReceipts.length, 1);
        assert.equal(recoveredReceipts[0].status, 'sent');
        assert.equal((await notification.mailbox()).length, 2, 'Receipt replay must not send a second guest email');
        assert.equal((await db('payment_refunds').where({ payment_id: guest.payment.id })).length, 1);
        console.log('PASS restricted Customer/Guest cancellation mail, invalid OTP and pending refund suppression, lost delivery acknowledgement and concurrent receipt replay');
      }

      // C09: verify both sides of the 120-minute cutoff through the signed,
      // Payment-owned path. Use the DB clock with a one-minute guard band
      // instead of a flaky equality assertion while HTTP requests execute.
      const boundary = await fixture({ customer: true });
      additionalFixtures.push(boundary);
      await db('payment_confirmation_outbox').insert({
        payment_id: boundary.payment.id, event_id: randomUUID(),
        payload: { bookingId: boundary.bookingId, paymentId: boundary.payment.id, status: 'succeeded' },
        status: 'completed',
      });
      const boundaryCancel = createCancellationProcessor(coreDatabase, client);
      const boundaryInput = {
        bookingId: boundary.bookingId, actor: { type: 'customer', userId: boundary.customer.userId },
      };
      const seatSnapshot = () => db('showtime_seats').where({ showtime_id: boundary.showtimes[1] })
        .orderBy('id').select('id', 'status', 'held_by_booking_id', 'hold_expires_at');
      const originalSeats = await seatSnapshot();
      await db('showtimes').where({ id: boundary.showtimes[1] }).update({
        starts_at: db.raw("clock_timestamp() + interval '119 minutes'"),
        ends_at: db.raw("clock_timestamp() + interval '219 minutes'"),
      });
      await assert.rejects(() => boundaryCancel(boundaryInput),
        (error) => error instanceof BookingError && error.code === 'CANCELLATION_TOO_CLOSE');
      assert.equal((await db('bookings').where({ id: boundary.bookingId }).first('status')).status, 'confirmed');
      assert.equal((await db('payments').where({ id: boundary.payment.id }).first('status')).status, 'succeeded');
      assert.equal((await db('tickets').where({ id: boundary.ticketsB[0].ticketId }).first('status')).status, 'valid');
      assert.deepEqual(await seatSnapshot(), originalSeats);
      assert.equal((await db('booking_cancellation_intents').where({ booking_id: boundary.bookingId })).length, 0);
      assert.equal((await db('payment_cancellation_reservations').where({ booking_id: boundary.bookingId })).length, 0);
      assert.equal((await db('payment_refunds').where({ payment_id: boundary.payment.id })).length, 0);

      // Move only this isolated fixture to the eligible side of the cutoff.
      await db('showtimes').where({ id: boundary.showtimes[1] }).update({
        starts_at: db.raw("clock_timestamp() + interval '121 minutes'"),
        ends_at: db.raw("clock_timestamp() + interval '221 minutes'"),
      });
      const boundaryResult = await boundaryCancel(boundaryInput);
      assert.equal(boundaryResult.httpStatus, 200);
      assert.equal((await db('bookings').where({ id: boundary.bookingId }).first('status')).status, 'cancelled');
      assert.equal((await db('payments').where({ id: boundary.payment.id }).first('status')).status, 'refunded');
      assert.equal((await db('tickets').where({ id: boundary.ticketsB[0].ticketId }).first('status')).status, 'cancelled');
      assert.ok((await seatSnapshot()).every((seat) => seat.status === 'available'
        && seat.held_by_booking_id === null && seat.hold_expires_at === null));
      const boundaryIntent = await db('booking_cancellation_intents').where({ booking_id: boundary.bookingId }).first();
      assert.equal(boundaryIntent.status, 'completed');
      assert.equal(Number(boundaryIntent.authoritative_amount_vnd), Number(boundary.payment.amount_vnd));
      const boundaryReservations = await db('payment_cancellation_reservations').where({ booking_id: boundary.bookingId });
      assert.equal(boundaryReservations.length, 1);
      assert.equal(boundaryReservations[0].status, 'refunded');
      assert.equal(Number(boundaryReservations[0].amount_vnd), Number(boundary.payment.amount_vnd));
      // Payment owns the authoritative amount via its reservation; refund rows
      // carry identity/status/timestamp, not a separate amount column.
      const [boundaryRefund] = await db('payment_refunds').where({ payment_id: boundary.payment.id });
      assert.ok(boundaryRefund);
      assert.equal(boundaryRefund.status, 'succeeded');
      assert.equal(boundaryRefund.refund_idempotency_key, `refund:${boundary.payment.id}`);
      assert.equal(boundaryReservations[0].refund_id, boundaryRefund.id);
      assert.equal(boundaryIntent.refund_id, boundaryRefund.id);
      assert.equal(new Date(boundaryRefund.refunded_at).toISOString(), boundaryResult.data.refundedAt);
      const boundaryReplay = await boundaryCancel(boundaryInput);
      assert.equal(boundaryReplay.httpStatus, 200);
      assert.deepEqual(boundaryReplay.data, boundaryResult.data);
      assert.equal(boundaryReplay.intentId, boundaryResult.intentId);
      assert.deepEqual(await db('payment_refunds').where({ payment_id: boundary.payment.id }), [boundaryRefund]);
      assert.deepEqual(await db('payment_cancellation_reservations').where({ booking_id: boundary.bookingId }), boundaryReservations);
      console.log('PASS C09 cancellation cutoff 119/121 minutes, full authoritative refund and idempotent replay');

      const racing = await fixture({ customer: true });
      additionalFixtures.push(racing);
      await db('payment_confirmation_outbox').insert({
        payment_id: racing.payment.id, event_id: randomUUID(),
        payload: { bookingId: racing.bookingId, paymentId: racing.payment.id, status: 'succeeded' },
        status: 'completed',
      });
      const [cancellation, checkin] = await Promise.allSettled([
        createCancellationProcessor(coreDatabase, client)({
          bookingId: racing.bookingId, actor: { type: 'customer', userId: racing.customer.userId },
        }),
        checkInTicket(coreDatabase, {
          userId: racing.staffB.userId, role: racing.staffB.role, cinemaId: racing.staffB.cinemaId,
        }, { ticketCode: racing.ticketsB[0].manualCode }),
      ]);
      const racingBooking = await db('bookings').where({ id: racing.bookingId }).first('status');
      const racingTicket = await db('tickets').where({ id: racing.ticketsB[0].ticketId }).first('status');
      assert.equal(Number(racingBooking.status === 'cancelled') + Number(racingTicket.status === 'used'), 1);
      assert.ok(cancellation.status === 'fulfilled' || checkin.status === 'fulfilled');
    } finally {
      if (server?.listening) await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      if (legacyServer?.listening) await new Promise((resolve, reject) => legacyServer.close((error) => (error ? reject(error) : resolve())));
      await Promise.all([coreRestricted?.destroy(), paymentRestricted?.destroy()]);
      if (challengeIds.length) await db('ticket_lookup_challenges').whereIn('id', challengeIds).del();
      for (const record of [data, ...additionalFixtures]) {
        const intent = await db('booking_cancellation_intents').where({ booking_id: record.bookingId }).first('id');
        if (intent) await db('payment_internal_event_receipts').where({ event_id: intent.id }).del();
        await db('payment_cancellation_reservations').where({ booking_id: record.bookingId }).del();
        await cleanup(record);
      }
    }
  });

  await t.test('cutover inventory blocks unresolved legacy refunds and notifications', async () => {
    const records = [];
    const coreRestricted = await openD12RuntimePool(connection, 'core');
    try {
      const database = coreRestricted || db;
      const baseline = await inspectCancellationCutover(database);
      for (const [status, notificationStatus] of [
        ['refund_pending', null], ['refunded', null], ['completed', 'unknown'], ['completed', null],
      ]) {
        const data = await fixture({ customer: true });
        records.push(data);
        await db('booking_cancellation_intents').insert({
          booking_id: data.bookingId, payment_id: data.payment.id,
          refund_idempotency_key: `refund:${data.payment.id}`, status,
          notification_status: notificationStatus,
        });
      }
      const blocked = await inspectCancellationCutover(database);
      assert.equal(blocked.ready, false);
      assert.equal(blocked.legacyRefunds, baseline.legacyRefunds + 2);
      assert.equal(blocked.legacyNotifications, baseline.legacyNotifications + 2);
      const preflight = () => spawnSync(process.execPath, [
        fileURLToPath(new URL('../../scripts/c10-cutover-preflight.mjs', import.meta.url)),
      ], {
        env: { ...process.env, DATABASE_URL: process.env.D12_CORE_TEST_URL || connection },
        encoding: 'utf8',
        timeout: 10000,
      });
      assert.equal(preflight().status, 1);
      await db('booking_cancellation_intents').whereIn('booking_id', records.map((record) => record.bookingId))
        .update({ status: 'completed', notification_status: 'sent' });
      assert.deepEqual(await inspectCancellationCutover(database), baseline);
      if (baseline.ready) assert.equal(preflight().status, 0);
    } finally {
      await coreRestricted?.destroy();
      for (const record of records) await cleanup(record);
    }
  });

  if (process.env.D12_C10_ONLY === '1') return;

  await t.test('reservation foundation rejects partial bindings and protects rollback', async () => {
    const data = await fixture({ customer: true });
    try {
      await assert.rejects(() => db('booking_cancellation_intents').insert({
        booking_id: data.bookingId,
        status: 'preparing',
        payment_id: data.payment.id,
      }), (error) => error.code === '23514');
      await assert.rejects(() => db('booking_cancellation_intents').insert({
        booking_id: data.bookingId,
        status: 'refund_pending',
      }), (error) => error.code === '23514');
      const [intent] = await db('booking_cancellation_intents')
        .insert({ booking_id: data.bookingId, status: 'preparing', payment_owned: true })
        .returning('id');
      await assert.rejects(() => ownedBindingGuardMigration.down(db), /Resolve Payment-owned cancellation intents/);
      await assert.rejects(() => db('booking_cancellation_intents').where({ id: intent.id }).update({
        status: 'completed',
        payment_id: data.payment.id,
        refund_idempotency_key: `refund:${data.payment.id}`,
      }), (error) => error.code === '23514');
      await assert.rejects(() => reservationFoundationMigration.down(db), /Resolve C10 reservation data/);
      await assert.rejects(
        () => db.transaction((trx) => assertBookingAllowsCheckin(trx, data.bookingId)),
        (error) => error.code === 'CANCELLATION_IN_PROGRESS',
      );
      await assert.rejects(
        () => db('booking_cancellation_intents').where({ booking_id: data.bookingId }).update({ status: 'failed' }),
        (error) => error.code === '23514',
      );
      await assert.rejects(() => db('booking_cancellation_intents').where({ id: intent.id }).update({
        status: 'refund_pending',
        payment_id: data.payment.id,
        refund_idempotency_key: `refund:${data.payment.id}`,
      }), (error) => error.code === '23514');
      await assert.rejects(() => db('booking_cancellation_intents').where({ id: intent.id }).update({
        status: 'refund_pending',
        payment_id: data.payment.id,
        refund_idempotency_key: 'invalid',
        reservation_version: randomUUID(),
        authoritative_amount_vnd: 85000,
      }), (error) => error.code === '23514');
      await db('booking_cancellation_intents').where({ id: intent.id }).update({
        status: 'refund_pending',
        payment_id: data.payment.id,
        refund_idempotency_key: `refund:${data.payment.id}`,
        reservation_version: randomUUID(),
        authoritative_amount_vnd: 85000,
      });
      await assert.rejects(
        () => db('booking_cancellation_intents').where({ id: intent.id }).update({ payment_owned: false }),
        (error) => error.code === '23514',
      );
      await assert.rejects(
        () => db('booking_cancellation_intents').where({ id: intent.id }).update({ refund_idempotency_key: 'changed' }),
        (error) => error.code === '23514',
      );
      await db('booking_cancellation_intents').where({ id: intent.id }).del();
      await db('payment_cancellation_reservations').insert({
        booking_id: data.bookingId,
        intent_id: intent.id,
        payment_id: data.payment.id,
        amount_vnd: 85000,
      });
      await assert.rejects(
        () => db('payment_cancellation_reservations')
          .where({ intent_id: intent.id }).update({ status: 'refunded' }),
        (error) => error.code === '23514',
      );
      await assert.rejects(() => reservationFoundationMigration.down(db), /Resolve C10 reservation data/);
    } finally {
      await db('payment_cancellation_reservations').where({ booking_id: data.bookingId }).del();
      await cleanup(data);
    }
  });

  await t.test('Customer cancellation completes once and atomically releases seats', async () => {
    const data = await fixture({ customer: true });
    try {
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client);
      const result = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'customer', userId: data.customer.userId },
      });
      assert.equal(result.httpStatus, 200);
      const retry = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'customer', userId: data.customer.userId },
      });
      assert.equal(retry.httpStatus, 200);
      assert.equal(refund.calls(), 1);
      assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('payments').where({ id: data.payment.id }).first()).status, 'refunded');
      assert.equal((await db('tickets').where({ booking_id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('showtime_seats').where({ showtime_id: data.showtimes[1] }).first()).status, 'available');
      assert.equal((await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status, 'completed');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('foreign Customer, close showtime and checked-in Ticket are rejected', async () => {
    const scenarios = [
      { customer: true, actor: { type: 'customer', userId: randomUUID() }, code: 'BOOKING_NOT_FOUND' },
      { customer: false, actor: { type: 'customer', userId: randomUUID() }, code: 'BOOKING_NOT_FOUND' },
      { customer: true, actor: { type: 'guest' }, guestOtp: true, code: 'BOOKING_NOT_FOUND' },
      { customer: true, close: true, actor: null, code: 'CANCELLATION_TOO_CLOSE' },
      { customer: true, checkedIn: true, actor: null, code: 'TICKET_ALREADY_CHECKED_IN' },
    ];
    for (const scenario of scenarios) {
      const data = await fixture(scenario);
      try {
        if (scenario.close) {
          await db('showtimes').where({ id: data.showtimes[1] }).update({
            starts_at: new Date(Date.now() + 60 * 60 * 1000),
          });
        }
        const refund = confirmedRefund(data);
        let guestAccess;
        if (scenario.guestOtp) {
          // A valid Guest OTP for an account-owned booking is still the wrong owner.
          const lookupId = randomUUID();
          await db('ticket_lookup_challenges').insert({
            id: lookupId, booking_id: data.bookingId, delivery_email: 'd07-guest@example.test',
            otp_hash: createHmac('sha256', lookupSecret).update(`${lookupId}:123456`).digest('hex'),
            expires_at: new Date(Date.now() + 600000),
          });
          guestAccess = { lookupId, code: '123456' };
        }
        const cancel = createCancellationProcessor(db, refund.client, scenario.guestOtp ? { lookupSecret } : undefined);
        await assert.rejects(() => cancel({
          bookingId: data.bookingId,
          actor: scenario.actor || { type: 'customer', userId: data.customer.userId },
          ...(guestAccess ? { guestAccess, requestIp: '192.0.2.32' } : {}),
        }), (error) => error instanceof BookingError && error.code === scenario.code);
        if (guestAccess) {
          assert.equal((await db('ticket_lookup_challenges').where({ id: guestAccess.lookupId }).first()).used_at, null);
          await db('ticket_lookup_challenges').where({ id: guestAccess.lookupId }).del();
        }
        assert.equal(refund.calls(), 0);
        assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'confirmed');
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('Guest OTP failure is durable and valid OTP consumes the challenge', async () => {
    const data = await fixture();
    const lookupId = randomUUID();
    const code = '123456';
    try {
      await db('ticket_lookup_challenges').insert({
        id: lookupId,
        booking_id: data.bookingId,
        delivery_email: 'd07-guest@example.test',
        otp_hash: createHmac('sha256', lookupSecret).update(`${lookupId}:${code}`).digest('hex'),
        expires_at: new Date(Date.now() + 10 * 60 * 1000),
      });
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client, { lookupSecret });
      await assert.rejects(() => cancel({
        bookingId: data.bookingId,
        actor: { type: 'guest' },
        guestAccess: { lookupId, code: '654321' },
        requestIp: '192.0.2.20',
      }), (error) => error instanceof BookingError && error.code === 'INVALID_OR_EXPIRED_CODE');
      assert.equal((await db('ticket_lookup_challenges').where({ id: lookupId }).first()).attempts, 1);
      const result = await cancel({
        bookingId: data.bookingId,
        actor: { type: 'guest' },
        guestAccess: { lookupId, code },
        requestIp: '192.0.2.20',
      });
      assert.equal(result.httpStatus, 200);
      const challenge = await db('ticket_lookup_challenges').where({ id: lookupId }).first();
      assert.ok(challenge.used_at);
      assert.ok(challenge.cancellation_intent_id);
    } finally {
      await db('ticket_lookup_challenges').where({ id: lookupId }).del();
      await cleanup(data);
    }
  });

  await t.test('Guest recovers a pending cancellation with a fresh OTP after expiry', async () => {
    const data = await fixture();
    const lookupId = randomUUID();
    const code = '123456';
    try {
      await db('ticket_lookup_challenges').insert({
        id: lookupId, booking_id: data.bookingId, delivery_email: 'd07-guest@example.test',
        otp_hash: createHmac('sha256', lookupSecret).update(`${lookupId}:${code}`).digest('hex'),
        expires_at: new Date(Date.now() + 60000),
      });
      const input = {
        bookingId: data.bookingId, actor: { type: 'guest' },
        guestAccess: { lookupId, code }, requestIp: '192.0.2.21',
      };
      const pending = createCancellationProcessor(db, { refund: async () => ({ status: 'pending' }) }, { lookupSecret });
      assert.equal((await pending(input)).httpStatus, 202);
      await db('ticket_lookup_challenges').where({ id: lookupId }).update({ expires_at: new Date(Date.now() - 1000) });
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client, { lookupSecret });
      await assert.rejects(() => cancel(input), (error) => error.code === 'INVALID_OR_EXPIRED_CODE');
      let freshCode;
      const lookup = createTicketLookupService(db, {
        secret: lookupSecret,
        mailer: { configured: true, async sendOtp(message) { freshCode = message.code; } },
      });
      const booking = await db('bookings').where({ id: data.bookingId }).first();
      const fresh = await lookup.request({ referenceCode: booking.reference_code, email: booking.guest_email }, '192.0.2.22');
      const result = await cancel({ ...input, guestAccess: { lookupId: fresh.lookupId, code: freshCode } });
      assert.equal(result.httpStatus, 200);
      assert.equal(refund.calls(), 1);
      await assert.rejects(() => guestRecoveryMigration.down(db), /multiple Guest challenges/);
    } finally {
      await db('ticket_lookup_challenges').where({ booking_id: data.bookingId }).del();
      await cleanup(data);
    }
  });

  await t.test('migration quarantines historical uncertain and previously attempted delivery', async () => {
    const data = await fixture({ customer: true });
    try {
      await createCancellationProcessor(db, confirmedRefund(data).client)({
        bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
      });
      const rollback = new Error('rollback migration test');
      await assert.rejects(() => db.transaction(async (trx) => {
        await notificationRecoveryMigration.down(trx);
        await trx('booking_cancellation_intents').where({ booking_id: data.bookingId })
          .update({ notification_status: 'pending', notification_attempts: 1 });
        await notificationRecoveryMigration.up(trx);
        const intent = await trx('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
        assert.equal(intent.notification_status, 'unknown');
        assert.equal(intent.notification_reconcile_after, null);
        await assert.rejects(() => notificationRecoveryMigration.down(trx), /uncertain cancellation notifications/);
        throw rollback;
      }), (error) => error === rollback);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('a lost authenticated Payment response recovers the same refund without weakening check-in', async () => {
    const data = await fixture({ customer: true });
    const identities = testServiceIdentities();
    const internalApiKey = 'synthetic-c10-internal-api-key-at-least-32';
    const paymentApp = createPaymentApp({ database: db, internalApiKey });
    paymentApp.locals.serviceIdentity = identities.payment;
    const server = paymentApp.listen(0, '127.0.0.1');
    try {
      await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
      const options = {
        baseUrl: `http://127.0.0.1:${server.address().port}`, internalApiKey, serviceIdentity: identities.core,
      };
      const lost = createPaymentRefundClient({
        ...options,
        async fetchImpl(...args) {
          const response = await globalThis.fetch(...args);
          await response.arrayBuffer();
          throw new Error('simulated lost response');
        },
      });
      const input = { bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } };
      assert.equal((await createCancellationProcessor(db, lost)(input)).httpStatus, 202);
      assert.equal((await db('payments').where({ id: data.payment.id }).first()).status, 'refunded');
      assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'confirmed');
      await assert.rejects(
        () => db.transaction((trx) => assertBookingAllowsCheckin(trx, data.bookingId)),
        (error) => error.code === 'CANCELLATION_IN_PROGRESS',
      );
      await db('booking_cancellation_intents').where({ booking_id: data.bookingId })
        .update({ refund_reconcile_after: null });
      await reconcilePendingCancellations(db, createPaymentRefundClient(options));
      const refunds = await db('payment_refunds').where({ payment_id: data.payment.id });
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].refund_idempotency_key, `refund:${data.payment.id}`);
      assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('tickets').where({ booking_id: data.bookingId }).first()).status, 'cancelled');
      assert.equal((await db('showtime_seats').where({ showtime_id: data.showtimes[1] }).first()).status, 'available');
    } finally {
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
      await cleanup(data);
    }
  });

  await t.test('unknown and definitive refund outcomes preserve valid states', async () => {
    for (const definitive of [false, true]) {
      const data = await fixture({ customer: true });
      try {
        const client = definitive
          ? { refund: async () => { throw new PaymentRefundError('REFUND_FAILED', 'failed', { status: 422, definitive: true }); } }
          : { refund: async () => { throw new Error('lost response'); } };
        const cancel = createCancellationProcessor(db, client);
        if (definitive) {
          await assert.rejects(() => cancel({
            bookingId: data.bookingId,
            actor: { type: 'customer', userId: data.customer.userId },
          }), (error) => error instanceof BookingError && error.code === 'REFUND_FAILED');
          const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
          assert.equal(intent.status, 'failed');
          await assert.doesNotReject(
            () => db.transaction((trx) => assertBookingAllowsCheckin(trx, data.bookingId)),
          );
        } else {
          const result = await cancel({
            bookingId: data.bookingId,
            actor: { type: 'customer', userId: data.customer.userId },
          });
          assert.equal(result.httpStatus, 202);
          assert.equal((await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status, 'refund_pending');
          assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'confirmed');
          await db('booking_cancellation_intents')
            .where({ booking_id: data.bookingId })
            .update({ refund_reconcile_after: new Date(Date.now() - 1000) });
          await reconcilePendingCancellations(db, confirmedRefund(data).client);
          assert.equal(
            (await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).status,
            'completed',
          );
        }
      } finally {
        await cleanup(data);
      }
    }
  });

  await t.test('concurrent recovery workers claim one refund and recover legacy refunded intents', async () => {
    const data = await fixture({ customer: true });
    let release = () => {};
    try {
      const cancel = createCancellationProcessor(db, { refund: async () => ({ status: 'pending' }) });
      await cancel({ bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } });
      await db('booking_cancellation_intents').where({ booking_id: data.bookingId })
        .update({ refund_reconcile_after: null });
      let entered;
      const started = new Promise((resolve) => { entered = resolve; });
      const blocked = new Promise((resolve) => { release = resolve; });
      const refund = confirmedRefund(data);
      const client = { refund: async (...args) => { entered(); await blocked; return refund.client.refund(...args); } };
      const first = reconcilePendingCancellations(db, client);
      await started;
      await reconcilePendingCancellations(db, client);
      release();
      await first;
      assert.equal(refund.calls(), 1);
      assert.equal((await db('bookings').where({ id: data.bookingId }).first()).status, 'cancelled');
    } finally {
      release();
      await cleanup(data);
    }

    const legacy = await fixture({ customer: true });
    try {
      const cancel = createCancellationProcessor(db, { refund: async () => ({ status: 'pending' }) });
      await cancel({ bookingId: legacy.bookingId, actor: { type: 'customer', userId: legacy.customer.userId } });
      await db('payments').where({ id: legacy.payment.id }).update({ status: 'refunded', refunded_at: new Date() });
      await db('booking_cancellation_intents').where({ booking_id: legacy.bookingId })
        .update({ status: 'refunded', refund_reconcile_after: null });
      await reconcilePendingCancellations(db, { refund: () => { throw new Error('unexpected refund'); } });
      assert.equal((await db('bookings').where({ id: legacy.bookingId }).first()).status, 'cancelled');
    } finally {
      await cleanup(legacy);
    }
  });

  await t.test('refund recovery isolates failed intents and schedules retries fairly with capped backoff', async () => {
    const fixtures = [await fixture({ customer: true }), await fixture({ customer: true }), await fixture({ customer: true })];
    try {
      for (const [index, data] of fixtures.entries()) {
        await createCancellationProcessor(db, { refund: async () => ({ status: 'pending' }) })({
          bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
        });
        await db('booking_cancellation_intents').where({ booking_id: data.bookingId })
          .update({ refund_reconcile_after: new Date(Date.now() - (fixtures.length - index) * 60000) });
      }
      await db('tickets').where({ booking_id: fixtures[0].bookingId }).del();
      const clients = new Map(fixtures.map((data) => [data.bookingId, confirmedRefund(data).client]));
      const client = { refund: (request) => clients.get(request.bookingId).refund(request) };
      await reconcilePendingCancellations(db, client, { limit: 2 });
      assert.equal((await db('bookings').where({ id: fixtures[1].bookingId }).first()).status, 'cancelled');
      let blocked = await db('booking_cancellation_intents').where({ booking_id: fixtures[0].bookingId }).first();
      assert.equal(blocked.refund_reconcile_attempts, 1);
      assert.ok(new Date(blocked.refund_reconcile_after).getTime() > Date.now());
      await reconcilePendingCancellations(db, client, { limit: 1 });
      assert.equal((await db('bookings').where({ id: fixtures[2].bookingId }).first()).status, 'cancelled');
      await db('booking_cancellation_intents').where({ id: blocked.id })
        .update({ refund_reconcile_after: new Date(Date.now() - 1000), refund_reconcile_attempts: 20 });
      await reconcilePendingCancellations(db, client, { limit: 1 });
      blocked = await db('booking_cancellation_intents').where({ id: blocked.id }).first();
      const delay = new Date(blocked.refund_reconcile_after).getTime() - Date.now();
      assert.equal(blocked.refund_reconcile_attempts, 21);
      assert.ok(delay > 295000 && delay <= 300000);
    } finally {
      for (const data of fixtures) await cleanup(data);
    }
  });

  await t.test('notification recovery isolates individual failures and does not interfere with refunds', async () => {
    const fixtures = [await fixture({ customer: true }), await fixture({ customer: true })];
    try {
      for (const data of fixtures) {
        await createCancellationProcessor(db, confirmedRefund(data).client)({
          bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
        });
      }
      await db('booking_cancellation_intents').where({ booking_id: fixtures[0].bookingId })
        .update({ notification_reconcile_after: new Date(Date.now() - 60000) });
      const before = await Promise.all(fixtures.map((data) => db('booking_cancellation_intents')
        .where({ booking_id: data.bookingId }).first()));
      const calls = [];
      const notifier = {
        configured: true,
        transport: 'smtp',
        async sendCancellation(_payload, intentId) {
          calls.push(intentId);
          if (intentId === before[0].id) throw new Error('ambiguous');
        },
      };
      await reconcileCancellationNotifications(db, notifier);
      const statuses = await Promise.all(fixtures.map((data) => db('booking_cancellation_intents')
        .where({ booking_id: data.bookingId }).first()));
      assert.deepEqual(calls, before.map((intent) => intent.id));
      assert.equal(statuses[0].notification_status, 'unknown');
      assert.equal(statuses[1].notification_status, 'sent');
      assert.ok(statuses.every((intent) => intent.status === 'completed'));
    } finally {
      for (const data of fixtures) await cleanup(data);
    }
  });

  await t.test('request and notification worker share one in-flight SMTP claim', async () => {
    const data = await fixture({ customer: true });
    let release = () => {};
    try {
      let entered;
      const started = new Promise((resolve) => { entered = resolve; });
      const blocked = new Promise((resolve) => { release = resolve; });
      let calls = 0;
      const notifier = {
        configured: true,
        transport: 'smtp',
        async sendCancellation() { calls += 1; entered(); await blocked; },
      };
      const input = { bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } };
      const cancel = createCancellationProcessor(db, confirmedRefund(data).client, { notifier });
      const first = cancel(input);
      await started;
      await reconcileCancellationNotifications(db, notifier);
      assert.equal((await cancel(input)).httpStatus, 200);
      release();
      assert.equal((await first).httpStatus, 200);
      assert.equal(calls, 1);
    } finally {
      release();
      await cleanup(data);
    }
  });

  await t.test('ambiguous SMTP is quarantined, including an interrupted processing claim', async () => {
    const data = await fixture({ customer: true });
    try {
      let calls = 0;
      const notifier = {
        configured: true,
        transport: 'smtp',
        async sendCancellation() { calls += 1; throw new Error('ambiguous SMTP'); },
      };
      const cancel = createCancellationProcessor(db, confirmedRefund(data).client, { notifier });
      const input = { bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } };
      assert.equal((await cancel(input)).httpStatus, 200);
      const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
      assert.equal(intent.notification_status, 'unknown');
      assert.equal(intent.notification_reconcile_after, null);
      await cancel(input);
      await reconcileCancellationNotifications(db, notifier);
      assert.equal(calls, 1);
      await db('booking_cancellation_intents').where({ id: intent.id }).update({
        notification_status: 'processing',
        notification_reconcile_after: new Date(Date.now() - 1000),
        notification_claim_token: randomUUID(),
      });
      await reconcileCancellationNotifications(db, notifier);
      const recovered = await db('booking_cancellation_intents').where({ id: intent.id }).first();
      assert.equal(recovered.notification_status, 'unknown');
      assert.equal(recovered.notification_reconcile_after, null);
      assert.equal(calls, 1);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('REST retry reuses the saved event and payload after source data changes', async () => {
    const data = await fixture({ customer: true });
    try {
      const calls = [];
      const notifier = {
        configured: true,
        transport: 'rest',
        async sendCancellation(payload, eventId) {
          calls.push({ payload, eventId });
          if (calls.length === 1) throw new NotificationClientError('NOTIFICATION_DELIVERY_UNCONFIRMED');
        },
      };
      const cancel = createCancellationProcessor(db, confirmedRefund(data).client, { notifier });
      await cancel({ bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId } });
      const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
      assert.equal(intent.notification_status, 'unknown');
      assert.ok(intent.notification_reconcile_after);
      await db('payments').where({ id: data.payment.id }).update({ amount_vnd: 12345 });
      await db('booking_cancellation_intents').where({ id: intent.id })
        .update({ notification_reconcile_after: new Date(Date.now() - 1000) });
      await Promise.all([
        reconcileCancellationNotifications(db, notifier),
        deliverCancellationNotification(db, notifier, intent.id),
      ]);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[1], calls[0]);
      assert.equal(calls[0].eventId, intent.id);
      assert.equal((await db('booking_cancellation_intents').where({ id: intent.id }).first()).notification_status, 'sent');
    } finally {
      await cleanup(data);
    }
  });

  await t.test('REST retries are bounded and missing recipients are quarantined', async () => {
    const data = await fixture({ customer: true });
    try {
      let calls = 0;
      const notifier = {
        configured: true,
        transport: 'rest',
        async sendCancellation() {
          calls += 1;
          throw new NotificationClientError('NOTIFICATION_DELIVERY_UNCONFIRMED');
        },
      };
      await createCancellationProcessor(db, confirmedRefund(data).client, { notifier })({
        bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
      });
      for (let attempt = 1; attempt < 5; attempt += 1) {
        await db('booking_cancellation_intents').where({ booking_id: data.bookingId })
          .update({ notification_reconcile_after: new Date(Date.now() - 1000) });
        await reconcileCancellationNotifications(db, notifier);
      }
      const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
      assert.equal(calls, 5);
      assert.equal(intent.notification_status, 'unknown');
      assert.equal(intent.notification_reconcile_after, null);
      await reconcileCancellationNotifications(db, notifier);
      assert.equal(calls, 5);
    } finally {
      await cleanup(data);
    }

    const noEmail = await fixture({ customer: true });
    try {
      await createCancellationProcessor(db, confirmedRefund(noEmail).client)({
        bookingId: noEmail.bookingId, actor: { type: 'customer', userId: noEmail.customer.userId },
      });
      await db('bookings').where({ id: noEmail.bookingId }).update({ user_id: null, guest_email: null });
      let calls = 0;
      await reconcileCancellationNotifications(db, {
        configured: true, transport: 'smtp', async sendCancellation() { calls += 1; },
      });
      const intent = await db('booking_cancellation_intents').where({ booking_id: noEmail.bookingId }).first();
      assert.equal(calls, 0);
      assert.equal(intent.notification_status, 'unknown');
      assert.equal(intent.notification_reconcile_after, null);
      assert.equal(intent.notification_sent_at, null);
    } finally {
      await cleanup(noEmail);
    }
  });

  await t.test('a REST retry is quarantined rather than sent through a changed transport', async () => {
    const data = await fixture({ customer: true });
    try {
      const rest = {
        configured: true,
        transport: 'rest',
        async sendCancellation() { throw new NotificationClientError('NOTIFICATION_DELIVERY_UNCONFIRMED'); },
      };
      await createCancellationProcessor(db, confirmedRefund(data).client, { notifier: rest })({
        bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
      });
      await db('booking_cancellation_intents').where({ booking_id: data.bookingId })
        .update({ notification_reconcile_after: new Date(Date.now() - 1000) });
      let calls = 0;
      await reconcileCancellationNotifications(db, {
        configured: true, transport: 'smtp', async sendCancellation() { calls += 1; },
      });
      const intent = await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first();
      assert.equal(calls, 0);
      assert.equal(intent.notification_status, 'unknown');
      assert.equal(intent.notification_reconcile_after, null);
    } finally {
      await cleanup(data);
    }
  });

  await t.test('real Core SIGTERM drains a notification worker blocked on its claim', { timeout: 30000 }, async () => {
    const data = await fixture({ customer: true });
    const receiver = createServer((_req, res) => {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: true }));
    });
    const portReservation = createServer();
    let child;
    let transaction;
    try {
      await createCancellationProcessor(db, confirmedRefund(data).client)({
        bookingId: data.bookingId, actor: { type: 'customer', userId: data.customer.userId },
      });
      await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve));
      await new Promise((resolve) => portReservation.listen(0, '127.0.0.1', resolve));
      const port = portReservation.address().port;
      await new Promise((resolve) => portReservation.close(resolve));
      const coreKeys = generateKeyPairSync('ed25519');
      const paymentKeys = generateKeyPairSync('ed25519');
      const applicationName = `c10-shutdown-${randomUUID()}`;
      const env = {
        ...process.env,
        DATABASE_URL: connection,
        PGAPPNAME: applicationName,
        PORT: String(port),
        D12_CORE_PRIVATE_KEY: coreKeys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
        D12_PAYMENT_PUBLIC_KEY: paymentKeys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
        D11_NOTIFICATION_URL: `http://127.0.0.1:${receiver.address().port}`,
        D11_INTERNAL_API_KEY: 'synthetic-notification-api-key-123456',
        D11_INTERNAL_HMAC_SECRET: 'synthetic-notification-hmac-key-12345',
        NOTIFICATION_SERVICE_URL: '',
      };
      transaction = await db.transaction();
      await transaction('booking_cancellation_intents').where({ booking_id: data.bookingId }).forUpdate().first();
      child = spawn(process.execPath, ['src/server.js'], { cwd: process.cwd(), env, stdio: 'ignore' });
      const exit = once(child, 'exit');
      let blocked = false;
      for (let i = 0; i < 200; i += 1) {
        if (child.exitCode !== null) throw new Error('Core exited before worker claim');
        const row = await db('pg_stat_activity')
          .where({ application_name: applicationName, wait_event_type: 'Lock' })
          .where('query', 'like', '%booking_cancellation_intents%').first('pid');
        if (row) { blocked = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true, 'notification worker did not block on the held row');
      child.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(child.exitCode, null, 'Core must wait for the active worker');
      await transaction.commit();
      transaction = null;
      const [code, signal] = await exit;
      assert.equal(code, 0);
      assert.equal(signal, null);
      assert.equal((await db('booking_cancellation_intents').where({ booking_id: data.bookingId }).first()).notification_status, 'sent');
    } finally {
      if (transaction) await transaction.rollback();
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await once(child, 'exit');
      }
      if (receiver.listening) await new Promise((resolve) => receiver.close(resolve));
      if (portReservation.listening) await new Promise((resolve) => portReservation.close(resolve));
      await cleanup(data);
    }
  });

  await t.test('cancellation and Staff check-in serialize to one winner', async () => {
    const data = await fixture({ customer: true });
    try {
      const refund = confirmedRefund(data);
      const cancel = createCancellationProcessor(db, refund.client);
      const results = await Promise.allSettled([
        cancel({
          bookingId: data.bookingId,
          actor: { type: 'customer', userId: data.customer.userId },
        }),
        checkInTicket(db, {
          userId: data.staffB.userId,
          role: data.staffB.role,
          cinemaId: data.staffB.cinemaId,
        }, { ticketCode: data.ticketsB[0].manualCode }),
      ]);
      const ticket = await db('tickets').where({ id: data.ticketsB[0].ticketId }).first();
      const booking = await db('bookings').where({ id: data.bookingId }).first();
      assert.equal(
        Number(booking.status === 'cancelled') + Number(ticket.status === 'used'),
        1,
      );
      assert.ok(results.some((result) => result.status === 'fulfilled'));
    } finally {
      await cleanup(data);
    }
  });

});
