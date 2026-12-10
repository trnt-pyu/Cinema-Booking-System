import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import QRCode from 'qrcode';
import { lookupRequestSchema, lookupVerifySchema } from './ticket.lookup.schemas.js';
import { rotateTicketQrForAuthorizedBooking } from './ticket.service.js';

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const GENERIC = 'Nếu thông tin đặt vé hợp lệ, mã xác minh sẽ được gửi đến email đã đăng ký.';

export class TicketLookupError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = 'TicketLookupError';
    this.code = code;
    this.status = status;
  }
}

const hmac = (secret, value) => createHmac('sha256', secret).update(value).digest('hex');

function safeEquals(a, b) {
  const left = Buffer.from(a || '', 'hex');
  const right = Buffer.from(b || '', 'hex');
  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}

// Persistent, atomic rate limiting. Keys contain only keyed digests, not raw IP/email.
async function hitRateLimit(db, secret, key, limit) {
  const digest = hmac(secret, key);
  const sql = `
    INSERT INTO ticket_lookup_rate_limits AS t (key_hash, window_started_at, attempt_count)
    VALUES (?, NOW(), 1)
    ON CONFLICT (key_hash) DO UPDATE SET
      attempt_count = CASE WHEN t.window_started_at <= NOW() - INTERVAL '15 minutes'
        THEN 1 ELSE t.attempt_count + 1 END,
      window_started_at = CASE WHEN t.window_started_at <= NOW() - INTERVAL '15 minutes'
        THEN NOW() ELSE t.window_started_at END
    RETURNING attempt_count
  `;
  const { rows } = await db.raw(sql, [digest]);
  if (rows[0].attempt_count > limit) throw new TicketLookupError('RATE_LIMITED', 429);
}

async function loadBooking(db, referenceCode, email) {
  return db('bookings as b')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .where({ 'b.reference_code': referenceCode, 'b.status': 'confirmed' })
    .andWhere(function () {
      this.whereRaw('LOWER(b.guest_email) = ?', [email])
        .orWhereRaw('LOWER(u.email) = ?', [email]);
    })
    .first(['b.id', 'b.reference_code']);
}

async function loadTicketRows(db, bookingId) {
  return db('tickets as t')
    .join('booking_seats as bs', 'bs.id', 't.booking_seat_id')
    .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
    .join('seats as s', 's.id', 'ss.seat_id')
    .join('bookings as b', 'b.id', 't.booking_id')
    .join('showtimes as sh', 'sh.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .join('rooms as r', 'r.id', 'sh.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .where('t.booking_id', bookingId)
    .andWhere('bs.booking_id', bookingId)
    .select({
      ticketId: 't.id', status: 't.status', rowLabel: 's.row_label',
      seatNumber: 's.seat_number', movieTitle: 'm.title',
      cinemaName: 'c.name', roomName: 'r.name', startsAt: 'sh.starts_at',
      referenceCode: 'b.reference_code',
    })
    .orderBy('s.row_label').orderBy('s.seat_number');
}

export function assertCancellationLookupSecret(secret) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new TicketLookupError('LOOKUP_UNAVAILABLE', 503);
  }
}

function assertSecret(secret) {
  assertCancellationLookupSecret(secret);
}

export async function applyCancellationVerificationRateLimits(
  db,
  secret,
  { lookupId },
  ip = 'unknown',
) {
  assertSecret(secret);
  await hitRateLimit(db, secret, `verify-ip:${ip}`, 25);
  await hitRateLimit(db, secret, `verify-id:${lookupId}`, 7);
}

export async function verifyCancellationChallenge(
  trx,
  secret,
  { bookingId, guestEmail, lookupId, code, intentId = null },
) {
  assertSecret(secret);
  const challenge = await trx('ticket_lookup_challenges')
    .where({ id: lookupId })
    .forUpdate()
    .first([
      'id',
      'booking_id',
      'delivery_email',
      'otp_hash',
      'expires_at',
      'used_at',
      'attempts',
      'cancellation_intent_id',
    ]);
  const expired = !challenge
    || new Date(challenge.expires_at).getTime() <= Date.now()
    || challenge.attempts >= 5;
  const bookingMatches = challenge
    && challenge.booking_id?.toLowerCase() === bookingId.toLowerCase()
    && challenge.delivery_email?.toLowerCase() === guestEmail?.toLowerCase();
  const replayMatches = challenge?.used_at
    && intentId
    && challenge.cancellation_intent_id?.toLowerCase() === intentId.toLowerCase();
  const expected = hmac(secret, `${lookupId}:${code}`);
  const codeMatches = challenge && safeEquals(expected, challenge.otp_hash);
  if (
    expired
    || !bookingMatches
    || !codeMatches
    || (challenge.used_at && !replayMatches)
  ) {
    if (challenge && !challenge.used_at && !expired) {
      await trx('ticket_lookup_challenges')
        .where({ id: challenge.id })
        .increment('attempts', 1);
    }
    return null;
  }
  return challenge;
}

export async function consumeCancellationChallenge(trx, challenge, intentId) {
  if (challenge.cancellation_intent_id) {
    if (challenge.cancellation_intent_id !== intentId) {
      throw new TicketLookupError('INVALID_OR_EXPIRED_CODE');
    }
    return;
  }
  const consumed = await trx('ticket_lookup_challenges')
    .where({ id: challenge.id, booking_id: challenge.booking_id, used_at: null })
    .update({
      used_at: trx.fn.now(),
      cancellation_intent_id: intentId,
    });
  if (consumed !== 1) throw new TicketLookupError('INVALID_OR_EXPIRED_CODE');
}

function assertRequestConfig(secret, mailer) {
  assertSecret(secret);
  if (!mailer?.configured || typeof mailer.sendOtp !== 'function') {
    throw new TicketLookupError('LOOKUP_UNAVAILABLE', 503);
  }
}

/**
 * Public flow: request challenge by booking reference + email; verify emailed OTP.
 * QR bearer credentials are rotated only AFTER successful verification.
 * A freshly generated QR cannot be recovered from qr_token_hash after refresh.
 */
export function createTicketLookupService(db, { secret, mailer, logger = console } = {}) {
  return {
    async request(input, ip = 'unknown') {
      assertRequestConfig(secret, mailer);

      const parsed = lookupRequestSchema.safeParse(input);

      if (!parsed.success) {
        throw new TicketLookupError('VALIDATION_ERROR');
      }

      const { referenceCode, email } = parsed.data;

      // Apply IP abuse protection before querying booking information.
      await hitRateLimit(db, secret, `lookup-ip:${ip}`, 30);

      // Return the same response shape for matched and unmatched requests.
      const lookupId = randomUUID();

      const response = {
        lookupId,
        expiresInSeconds: 600,
        message: GENERIC,
      };

      const booking = await loadBooking(db, referenceCode, email);

      if (!booking) {
        return response;
      }

      const hasTicket = await db('tickets')
        .where({ booking_id: booking.id })
        .first('id');

      if (!hasTicket) {
        return response;
      }

      // Only confirmed bookings with a matching email and ticket consume
      // recipient/booking quotas. Suppress delivery without revealing a match.
      try {
        await hitRateLimit(db, secret, `lookup-email:${email}`, 6);
        await hitRateLimit(
          db,
          secret,
          `lookup-booking:${booking.id}`,
          8,
        );
      } catch (error) {
        if (
          error instanceof TicketLookupError &&
          error.code === 'RATE_LIMITED'
        ) {
          // Preserve the generic response to avoid booking enumeration.
          return response;
        }

        throw error;
      }

      const code = String(
        randomInt(0, 1_000_000),
      ).padStart(6, '0');

      const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
      await db('ticket_lookup_challenges').insert({
        id: lookupId,
        booking_id: booking.id,
        delivery_email: email,
        otp_hash: hmac(secret, `${lookupId}:${code}`),
        expires_at: expiresAt,
      });

      try {
        await mailer.sendOtp({ to: email, code, expiresAt, lookupId });
      } catch {
        await db('ticket_lookup_challenges')
          .where({ id: lookupId })
          .del();

        logger.warn('TICKET_LOOKUP_OTP_DELIVERY_FAILED');
      }

      return response;
    },

    async verify(input, ip = 'unknown') {
      assertSecret(secret);
      const parsed = lookupVerifySchema.safeParse(input);
      if (!parsed.success) throw new TicketLookupError('VALIDATION_ERROR');
      const { lookupId, code } = parsed.data;
      await hitRateLimit(db, secret, `verify-ip:${ip}`, 25);
      await hitRateLimit(db, secret, `verify-id:${lookupId}`, 7);
      const result = await db.transaction(async (trx) => {
        const challenge = await trx('ticket_lookup_challenges')
          .where({ id: lookupId }).forUpdate().first();
        if (!challenge || challenge.used_at || challenge.attempts >= 5 ||
            new Date(challenge.expires_at).getTime() <= Date.now()) {
          return { error: 'INVALID_OR_EXPIRED_CODE' };
        }
        const expected = hmac(secret, `${lookupId}:${code}`);
        if (!safeEquals(expected, challenge.otp_hash)) {
          await trx('ticket_lookup_challenges').where({ id: lookupId }).increment('attempts', 1);
          return { error: 'INVALID_OR_EXPIRED_CODE' }; // Commit the failed attempt.
        }
        await trx('ticket_lookup_challenges').where({ id: lookupId }).update({ used_at: new Date() });
        const booking = await trx('bookings').where({ id: challenge.booking_id, status: 'confirmed' })
          .first(['id', 'reference_code', 'guest_email']);
        if (!booking) return { error: 'INVALID_OR_EXPIRED_CODE' };
        const rows = await loadTicketRows(trx, booking.id);
        if (!rows.length) return { error: 'INVALID_OR_EXPIRED_CODE' };
        const tickets = [];
        for (const row of rows) {
          const credential = row.status === 'valid'
            ? (await rotateTicketQrForAuthorizedBooking(trx, {
              ticketId: row.ticketId, verifiedBookingId: booking.id,
            }))
            : { qrCode: null, manualCode: null };
          tickets.push({
            ticketId: row.ticketId, seatLabel: `${row.rowLabel}${row.seatNumber}`,
            status: row.status, qrCode: credential.qrCode, manualCode: credential.manualCode,
            movieTitle: row.movieTitle, cinemaName: row.cinemaName,
            roomName: row.roomName, startsAt: row.startsAt,
          });
        }
        return {
          booking: {
            bookingId: booking.id,
            referenceCode: booking.reference_code,
          },
          deliveryEmail: challenge.delivery_email,
          tickets,
        };
      });
      if (result.error) throw new TicketLookupError(result.error);
      const tickets = await Promise.all(result.tickets.map(async (t) => ({
        ...t, qrDataUrl: t.qrCode ? await QRCode.toDataURL(t.qrCode, { width: 240, margin: 2 }) : null,
      })));
      let emailSent = false;
      if (typeof mailer?.sendConfirmation === 'function') {
        try {
          // SMTP is best-effort after the committed credential rotation.
          await mailer.sendConfirmation({ to: result.deliveryEmail, booking: result.booking, tickets, eventId: randomUUID() });
          emailSent = true;
        } catch {
          logger.warn('TICKET_CONFIRMATION_EMAIL_FAILED');
        }
      } else {
        logger.warn('TICKET_CONFIRMATION_EMAIL_UNAVAILABLE');
      }
      // Allowlist response properties. Never expose the additional raw QR bearer token.
      // qrDataUrl is still a usable QR credential; keep no-store and in-memory frontend handling.
      const publicTickets = tickets.map((ticket) => ({
        ticketId: ticket.ticketId,
        seatLabel: ticket.seatLabel,
        status: ticket.status,
        qrDataUrl: ticket.qrDataUrl,
        manualCode: ticket.manualCode,
        movieTitle: ticket.movieTitle,
        cinemaName: ticket.cinemaName,
        roomName: ticket.roomName,
        startsAt: ticket.startsAt,
      }));
      return {
        booking: result.booking,
        deliveryEmail: result.deliveryEmail,
        tickets: publicTickets,
        emailSent,
      };
    },
  };
}
