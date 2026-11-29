import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import { issueTicketsForConfirmedBooking, verifyTicketQrToken } from '../../src/modules/ticket/ticket.service.js';
import { createTicketLookupService } from '../../src/modules/ticket/ticket.lookup.service.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || new URL(connection).pathname !== '/cinema_test') {
  throw new Error('D-06 integration tests only run on cinema_test');
}
const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });
const rollbackSentinel = new Error('D06_ROLLBACK');

async function insertId(trx, table, data) {
  const [row] = await trx(table).insert(data).returning('id');
  return row.id;
}

test('D-06: verified guest lookup, OTP attempts, no enumeration, QR rotation and email', async (t) => {
  t.after(async () => db.destroy());
  let passed = false;
  try {
    await db.transaction(async (trx) => {
      const cinemaId = await insertId(trx, 'cinemas', { name: `D06 CI ${randomUUID()}`, address: 'Sandbox' });
      const roomId = await insertId(trx, 'rooms', { cinema_id: cinemaId, name: 'D06 Room' });
      const seatId = await insertId(trx, 'seats', { room_id: roomId, row_label: 'A', seat_number: 1 });
      const movieId = await insertId(trx, 'movies', { title: 'D06 Movie', duration_minutes: 100 });
      const showtimeId = await insertId(trx, 'showtimes', {
        movie_id: movieId, room_id: roomId,
        starts_at: '2030-07-20T10:00:00Z', ends_at: '2030-07-20T11:40:00Z',
      });
      const showtimeSeatId = await insertId(trx, 'showtime_seats', {
        showtime_id: showtimeId, seat_id: seatId, status: 'sold',
      });
      const reference = `BK-D06-${randomUUID()}`;
      const bookingId = await insertId(trx, 'bookings', {
        showtime_id: showtimeId, guest_email: 'guest@example.invalid',
        reference_code: reference, status: 'confirmed', total_amount_vnd: 85000,
      });
      await insertId(trx, 'booking_seats', {
        booking_id: bookingId, showtime_seat_id: showtimeSeatId, unit_price_vnd: 85000,
      });
      const issued = await trx.transaction(tx => issueTicketsForConfirmedBooking(tx, bookingId));
      assert.equal(issued.createdCount, 1);
      const originalQR = issued.tickets[0].qrCode;
      const originalManual = issued.tickets[0].manualCode;

      const sentOtp = [];
      const delivered = [];
      const mailer = {
        configured: true,
        async sendOtp(msg) { sentOtp.push(msg); },
        async sendConfirmation(msg) { delivered.push(msg); },
      };
      const svc = createTicketLookupService(trx, {
        secret: 'd06-integration-test-pepper-not-real', mailer,
        logger: { warn: () => {} },
      });
      // Regression: unmatched emails must not exhaust the booking rate limit.
      const unmatchedResponses = [];

      for (let i = 0; i < 8; i += 1) {
        const result = await svc.request(
          {
            referenceCode: reference,
            email: `wrong-${i}@example.invalid`,
          },
          'ip-rate-limit-regression',
        );

        assert.ok(result.lookupId);
        assert.equal(result.expiresInSeconds, 600);

        unmatchedResponses.push(result);
      }

      assert.equal(sentOtp.length, 0);

      const unknown = unmatchedResponses[0];
      const rateKey = (key) => createHmac('sha256', 'd06-integration-test-pepper-not-real')
        .update(key).digest('hex');
      const emailKey = rateKey('lookup-email:guest@example.invalid');
      const bookingKey = rateKey(`lookup-booking:${bookingId}`);
      const bucket = (keyHash) => trx('ticket_lookup_rate_limits').where({ key_hash: keyHash }).first();
      const assertGenericWithoutChallenge = async (result) => {
        assert.match(result.lookupId, /^[0-9a-f-]{36}$/i);
        assert.equal(result.message, unknown.message);
        assert.equal(result.expiresInSeconds, 600);
        assert.deepEqual(Object.keys(result).sort(), ['expiresInSeconds', 'lookupId', 'message']);
        assert.equal(await trx('ticket_lookup_challenges').where({ id: result.lookupId }).first('id'), undefined);
      };

      // Role A regression: six nonexistent references with the same real email
      // must not consume the recipient quota or prevent a different IP receiving OTP.
      for (let i = 0; i < 6; i += 1) {
        const result = await svc.request({
          referenceCode: `BK-UNKNOWN-${randomUUID()}`,
          email: i % 2 === 0 ? 'GUEST@example.invalid' : 'guest@example.invalid',
        }, 'ip-email-attack');
        await assertGenericWithoutChallenge(result);
      }
      assert.equal(sentOtp.length, 0);
      assert.equal(await bucket(emailKey), undefined);
      assert.equal(await bucket(bookingKey), undefined);
      assert.equal((await bucket(rateKey('lookup-ip:ip-email-attack'))).attempt_count, 6);

      // Legitimate request is from a different IP than the same-email attack.
      // Retain the previous eight-wrong-emails regression as well.

      const start = await svc.request(
        {
          referenceCode: reference,
          email: 'GUEST@example.invalid',
        },
        'ip-rate-limit-regression',
      );

      assert.ok(start.lookupId);
      assert.equal(start.message, unknown.message);
      assert.deepEqual(Object.keys(start).sort(), Object.keys(unknown).sort());
      assert.equal((await bucket(emailKey)).attempt_count, 1);
      assert.equal((await bucket(bookingKey)).attempt_count, 1);
      assert.ok(await trx('ticket_lookup_challenges').where({ id: start.lookupId }).first('id'));
      assert.equal(sentOtp.length, 1);
      assert.equal(sentOtp[0].to, 'guest@example.invalid');
      const code = sentOtp[0].code;
      const incorrectCode = code === '000000'
        ? '000001'
        : '000000';

      await assert.rejects(
        () => svc.verify(
          {
            lookupId: start.lookupId,
            code: incorrectCode,
          },
          'ip-verify',
        ),
        (err) => err.code === 'INVALID_OR_EXPIRED_CODE',
      );
      const verified = await svc.verify({ lookupId: start.lookupId, code }, 'ip-verify');
      assert.equal(verified.booking.referenceCode, reference);
      assert.equal(verified.tickets.length, 1);
      assert.equal(verified.tickets[0].seatLabel, 'A1');
      assert.ok(verified.tickets[0].qrDataUrl.startsWith('data:image/png;base64,'));
      assert.equal(Object.hasOwn(verified.tickets[0], 'qrCode'), false);
      assert.equal((await verifyTicketQrToken(trx, originalQR)).valid, false);
      // Email transport receives the raw token; the public response never does.
      assert.equal((await verifyTicketQrToken(trx, delivered[0].tickets[0].qrCode)).valid, true);
      assert.match(verified.tickets[0].manualCode, /^ctm_v1_[0-9a-f]{32}$/);
      assert.notEqual(verified.tickets[0].manualCode, originalManual);
      assert.equal(verified.tickets[0].manualCode, delivered[0].tickets[0].manualCode);
      assert.equal(verified.emailSent, true);
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0].to, 'guest@example.invalid');
      await assert.rejects(() => svc.verify({ lookupId: start.lookupId, code }, 'ip-verify'),
        (err) => err.code === 'INVALID_OR_EXPIRED_CODE');
      assert.equal(await trx('ticket_lookup_challenges').where({ id: start.lookupId }).count('* as cnt').first().then(x=>Number(x.cnt)), 1);

      // Once the OTP exists, SMTP failure must not prevent successful verification.
      const offlineStart = await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, 'ip-offline-start');
      const offlineCode = sentOtp.at(-1).code;
      const offlineSvc = createTicketLookupService(trx, {
        secret: 'd06-integration-test-pepper-not-real',
        mailer: { configured: false },
        logger: { warn: () => {} },
      });
      const offlineVerified = await offlineSvc.verify({ lookupId: offlineStart.lookupId, code: offlineCode }, 'ip-offline-verify');
      assert.equal(offlineVerified.emailSent, false);
      assert.notEqual(offlineVerified.tickets[0].manualCode, verified.tickets[0].manualCode);
      assert.ok(offlineVerified.tickets[0].qrDataUrl.startsWith('data:image/png;base64,'));
      assert.equal(Object.hasOwn(offlineVerified.tickets[0], 'qrCode'), false);

      // Expiry is checked at the database challenge level.
      const expiredStart = await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, 'ip-expiry-start');
      const expiredCode = sentOtp.at(-1).code;
      await trx('ticket_lookup_challenges').where({ id: expiredStart.lookupId })
        .update({ expires_at: new Date(Date.now() - 60_000) });
      await assert.rejects(
        () => svc.verify({ lookupId: expiredStart.lookupId, code: expiredCode }, 'ip-expiry-verify'),
        (err) => err.code === 'INVALID_OR_EXPIRED_CODE',
      );

      // 5 wrong codes exhaust a challenge. A subsequently correct code is rejected.
      const attemptsStart = await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, 'ip-attempts-start');
      const attemptsCode = sentOtp.at(-1).code;
      const wrongCode = attemptsCode === '000000' ? '000001' : '000000';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await assert.rejects(
          () => svc.verify({ lookupId: attemptsStart.lookupId, code: wrongCode }, 'ip-attempts-verify'),
          (err) => err.code === 'INVALID_OR_EXPIRED_CODE',
        );
      }
      await assert.rejects(
        () => svc.verify({ lookupId: attemptsStart.lookupId, code: attemptsCode }, 'ip-attempts-verify'),
        (err) => err.code === 'INVALID_OR_EXPIRED_CODE',
      );
      const exhausted = await trx('ticket_lookup_challenges').where({ id: attemptsStart.lookupId }).first();
      assert.equal(exhausted.attempts, 5);

      // Six matched requests per email / 15 minutes can send OTP; a seventh
      // receives the same generic response but creates no challenge and sends no mail.
      // Four successful OTP requests were made above.
      for (let i = 0; i < 2; i += 1) {
        await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, `ip-limit-${i}`);
      }
      assert.equal(sentOtp.length, 6);
      assert.equal((await bucket(emailKey)).attempt_count, 6);
      assert.equal((await bucket(bookingKey)).attempt_count, 6);
      const emailBlocked = await svc.request({ referenceCode: reference, email: 'GUEST@example.invalid' }, 'ip-limit-overflow');
      await assertGenericWithoutChallenge(emailBlocked);
      assert.equal(sentOtp.length, 6);
      assert.equal((await bucket(emailKey)).attempt_count, 7);
      assert.equal((await bucket(bookingKey)).attempt_count, 6);

      // A nonexistent reference has the same public response even after the
      // recipient quota is exhausted and does not consume recipient/booking quota.
      const unknownAfterLimit = await svc.request({
        referenceCode: `BK-UNKNOWN-${randomUUID()}`, email: 'guest@example.invalid',
      }, 'ip-unknown-after-limit');
      await assertGenericWithoutChallenge(unknownAfterLimit);
      assert.equal(sentOtp.length, 6);
      assert.equal((await bucket(emailKey)).attempt_count, 7);
      assert.equal((await bucket(bookingKey)).attempt_count, 6);

      // Isolate the booking quota: simulate an expired email window without
      // expiring the booking window in this rollback-only fixture. This tests
      // the independent booking ceiling even though the email cap is lower.
      await trx('ticket_lookup_rate_limits').where({ key_hash: emailKey })
        .update({ window_started_at: new Date(Date.now() - 16 * 60_000) });
      for (let i = 0; i < 2; i += 1) {
        await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, `ip-booking-limit-${i}`);
      }
      assert.equal(sentOtp.length, 8);
      assert.equal((await bucket(emailKey)).attempt_count, 2);
      assert.equal((await bucket(bookingKey)).attempt_count, 8);
      const bookingBlocked = await svc.request({ referenceCode: reference, email: 'guest@example.invalid' }, 'ip-booking-overflow');
      await assertGenericWithoutChallenge(bookingBlocked);
      assert.equal(sentOtp.length, 8);
      assert.equal((await bucket(bookingKey)).attempt_count, 9);

      // IP abuse protection remains active for unmatched requests.
      const abuseIp = `ip-abuse-${randomUUID()}`;

      for (let i = 0; i < 30; i += 1) {
        await svc.request(
          {
            referenceCode: reference,
            email: `abuse-${i}@example.invalid`,
          },
          abuseIp,
        );
      }

      await assert.rejects(
        () => svc.request(
          {
            referenceCode: reference,
            email: 'abuse-overflow@example.invalid',
          },
          abuseIp,
        ),
        (err) => err.code === 'RATE_LIMITED' && err.status === 429,
      );
      passed = true;
      throw rollbackSentinel;
    });
  } catch (error) {
    if (error !== rollbackSentinel) throw error;
  }
  assert.equal(passed, true);
});
