import { randomUUID } from 'node:crypto';
import { BookingError } from './booking.service.js';
import {
  createCancellationIntent,
  TicketServiceError,
} from '../ticket/ticket.service.js';
import {
  applyCancellationVerificationRateLimits,
  assertCancellationLookupSecret,
  consumeCancellationChallenge,
  verifyCancellationChallenge,
} from '../ticket/ticket.lookup.service.js';
import { CANCELLATION_INTENT_STATUS } from '../ticket/ticket.contract.js';
import { PaymentRefundError } from './payment-refund.client.js';
import { NotificationClientError } from '../notification/notification-client.js';
import { logger, safeErrorMetadata } from '../../config/security-logger.js';

const CANCELLATION_WINDOW_MS = 120 * 60 * 1000;
const NOTIFICATION_MAX_ATTEMPTS = 5;

const ticketErrorMap = {
  BOOKING_NOT_FOUND: [404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.'],
  BOOKING_NOT_CONFIRMED: [409, 'BOOKING_NOT_CANCELLABLE', 'Booking hiện không thể hủy.'],
  TICKET_NOT_ISSUED: [409, 'BOOKING_NOT_CANCELLABLE', 'Booking chưa có vé hợp lệ để hủy.'],
  TICKET_ALREADY_CHECKED_IN: [409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được sử dụng, không thể hủy.'],
  PAYMENT_NOT_FOUND: [409, 'BOOKING_NOT_CANCELLABLE', 'Booking chưa có giao dịch thanh toán hợp lệ.'],
  PAYMENT_NOT_REFUNDABLE: [409, 'BOOKING_NOT_CANCELLABLE', 'Giao dịch thanh toán hiện không thể hoàn tiền.'],
  CANCELLATION_PAYMENT_MISMATCH: [409, 'CANCELLATION_PAYMENT_MISMATCH', 'Yêu cầu hủy không khớp giao dịch thanh toán hiện tại.'],
  CANCELLATION_IDEMPOTENCY_CONFLICT: [409, 'CANCELLATION_PAYMENT_MISMATCH', 'Yêu cầu hủy không khớp dữ liệu đã lưu.'],
  CANCELLATION_PAYMENT_STATE_MISMATCH: [503, 'CANCELLATION_UNAVAILABLE', 'Trạng thái hoàn tiền chưa thể đối soát.'],
  PAYMENT_REFUND_TIMESTAMP_MISSING: [503, 'CANCELLATION_UNAVAILABLE', 'Thiếu thời điểm hoàn tiền cần để đối soát.'],
  CANCELLATION_INTENT_NOT_FOUND: [503, 'CANCELLATION_UNAVAILABLE', 'Không thể cập nhật yêu cầu hủy.'],
  CANCELLATION_RESERVATION_UNAVAILABLE: [503, 'CANCELLATION_UNAVAILABLE', 'Chưa thể đối soát yêu cầu hủy.'],
};

function mapTicketError(error) {
  if (!(error instanceof TicketServiceError)) return error;
  const mapped = ticketErrorMap[error.code];
  return mapped
    ? new BookingError(...mapped)
    : new BookingError(409, 'BOOKING_NOT_CANCELLABLE', error.message);
}

function assertActor(booking, actor) {
  if (actor.type === 'customer') {
    if (
      !actor.userId
      || !booking.user_id
      || booking.user_id.toLowerCase() !== actor.userId.toLowerCase()
    ) {
      throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
    }
    return;
  }
  // #158: a booking the caller does not own is indistinguishable from a missing one.
  if (actor.type !== 'guest' || booking.user_id) {
    throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
  }
}

function successResult(intent, booking, payment) {
  const refundedAt = intent.refunded_at || payment?.refunded_at;
  if (!refundedAt || !Number.isFinite(new Date(refundedAt).getTime())) {
    throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Chưa thể đối soát thời điểm hoàn tiền.');
  }
  return {
    httpStatus: 200,
    data: {
      bookingId: booking.id,
      status: 'cancelled',
      paymentStatus: 'refunded',
      refundedAt: new Date(refundedAt).toISOString(),
    },
    notificationDue: true,
    intentId: intent.id,
  };
}

async function lockCancellationBooking(trx, bookingId) {
  return trx('bookings as b')
    .join('showtimes as st', 'st.id', 'b.showtime_id')
    .where('b.id', bookingId)
    .forUpdate('b')
    .first({
      id: 'b.id',
      userId: 'b.user_id',
      guestEmail: 'b.guest_email',
      referenceCode: 'b.reference_code',
      status: 'b.status',
      totalAmountVnd: 'b.total_amount_vnd',
      startsAt: 'st.starts_at',
    })
    .then((booking) => booking && ({
      ...booking,
      user_id: booking.userId,
      guest_email: booking.guestEmail,
    }));
}

async function loadLatestPayment(trx, bookingId) {
  return trx('payments')
    .where({ booking_id: bookingId })
    .orderBy('created_at', 'desc')
    .first(['id', 'booking_id', 'amount_vnd', 'status', 'refunded_at']);
}

async function lockTickets(trx, bookingId) {
  return trx('tickets')
    .where({ booking_id: bookingId })
    .orderBy('id', 'asc')
    .forUpdate()
    .select(['id', 'status']);
}

async function finalizeCancellation(db, bookingId, intentId, { paymentOwned = false } = {}) {
  return db.transaction(async (trx) => {
    const booking = await lockCancellationBooking(trx, bookingId);
    if (!booking) throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');

    const tickets = await lockTickets(trx, bookingId);
    const intent = await trx('booking_cancellation_intents')
      .where({ id: intentId, booking_id: bookingId })
      .forUpdate()
      .first();
    if (!intent) {
      throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Không tìm thấy yêu cầu hủy.');
    }
    if (intent.payment_owned !== paymentOwned) {
      throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Yêu cầu hủy cần đúng giao thức thanh toán.');
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      const payment = paymentOwned ? null : await loadLatestPayment(trx, bookingId);
      return successResult(intent, booking, payment);
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.FAILED) {
      throw new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.');
    }
    if (![CANCELLATION_INTENT_STATUS.REFUND_PENDING, CANCELLATION_INTENT_STATUS.REFUNDED].includes(intent.status)) {
      throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Trạng thái yêu cầu hủy không hợp lệ.');
    }
    if (booking.status !== 'confirmed' || tickets.length === 0 || tickets.some((ticket) => ticket.status !== 'valid')) {
      throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Booking hoặc vé đã thay đổi trong lúc xử lý.');
    }

    const payment = paymentOwned
      ? (intent.status === CANCELLATION_INTENT_STATUS.REFUNDED
        && intent.reservation_version && intent.authoritative_amount_vnd != null
        ? { status: 'refunded', refunded_at: intent.refunded_at } : null)
      : await trx('payments')
        .where({ id: intent.payment_id, booking_id: bookingId })
        .forUpdate()
        .first(['id', 'booking_id', 'amount_vnd', 'status', 'refunded_at']);
    if (payment?.status !== 'refunded' || !payment.refunded_at) {
      return null;
    }

    const seatRows = await trx('booking_seats as bs')
      .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
      .where('bs.booking_id', bookingId)
      .forUpdate('ss')
      .orderBy('ss.id', 'asc')
      .select(['ss.id', 'ss.status']);
    if (seatRows.length === 0 || seatRows.some((seat) => seat.status !== 'sold')) {
      throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Trạng thái ghế không còn nhất quán.');
    }

    const [completedIntent] = await trx('booking_cancellation_intents')
      .where({ id: intent.id })
      .update({
        status: CANCELLATION_INTENT_STATUS.COMPLETED,
        refunded_at: payment.refunded_at,
        completed_at: trx.fn.now(),
        refund_reconcile_after: null,
        notification_idempotency_key: `cancellation:${intent.id}`,
        notification_status: 'pending',
        notification_reconcile_after: trx.fn.now(),
      })
      .returning('*');
    const bookingUpdates = await trx('bookings')
      .where({ id: bookingId, status: 'confirmed' })
      .update({ status: 'cancelled', updated_at: trx.fn.now() });
    const ticketUpdates = await trx('tickets')
      .where({ booking_id: bookingId, status: 'valid' })
      .update({ status: 'cancelled' });
    const seatUpdates = await trx('showtime_seats')
      .whereIn('id', seatRows.map((seat) => seat.id))
      .andWhere({ status: 'sold' })
      .update({ status: 'available', held_by_booking_id: null, hold_expires_at: null });
    if (
      bookingUpdates !== 1
      || ticketUpdates !== tickets.length
      || seatUpdates !== seatRows.length
    ) {
      throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Không thể hoàn tất hủy nhất quán.');
    }

    return successResult(completedIntent, { ...booking, status: 'cancelled' }, payment);
  });
}

async function markRefundPending(db, intentId, refundId = null) {
  await db('booking_cancellation_intents')
    .where({ id: intentId, status: CANCELLATION_INTENT_STATUS.REFUND_PENDING, payment_owned: false })
    .update({
      refund_id: refundId,
      refund_reconcile_after: db.raw(
        "clock_timestamp() + LEAST(300, 10 * POWER(2, LEAST(refund_reconcile_attempts, 5))) * interval '1 second'",
      ),
    });
}

async function markRefundFailed(db, intentId) {
  const updated = await db.transaction(async (trx) => {
    const intent = await trx('booking_cancellation_intents')
      .where({ id: intentId })
      .forUpdate()
      .first(['id', 'status', 'payment_owned']);
    if (!intent) return 0;
    if (intent.payment_owned) return 0;
    if (intent.status === CANCELLATION_INTENT_STATUS.FAILED) return 1;
    if (intent.status !== CANCELLATION_INTENT_STATUS.REFUND_PENDING) return 0;
    return trx('booking_cancellation_intents')
      .where({ id: intentId, status: CANCELLATION_INTENT_STATUS.REFUND_PENDING })
      .update({
        status: CANCELLATION_INTENT_STATUS.FAILED,
        refund_reconcile_after: null,
      });
  });
  if (updated !== 1) {
    throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Trạng thái refund đã thay đổi.');
  }
}

async function prepareCancellation(db, {
  bookingId,
  actor,
  guestAccess,
  lookupSecret,
  requestIp,
}) {
  if (actor.type === 'guest') {
    await applyCancellationVerificationRateLimits(db, lookupSecret, guestAccess, requestIp);
  }
  return db.transaction(async (trx) => {
    const booking = await lockCancellationBooking(trx, bookingId);
    if (!booking) throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
    assertActor(booking, actor);

    const existingIntent = await trx('booking_cancellation_intents')
      .where({ booking_id: bookingId })
      .forUpdate()
      .first();
    if (existingIntent?.payment_owned) {
      throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Yêu cầu hủy cần đúng giao thức thanh toán.');
    }
    if (booking.status === 'cancelled' && !existingIntent) {
      throw new BookingError(409, 'ALREADY_CANCELLED', 'Booking đã được hủy.');
    }
    let challenge;
    if (actor.type === 'guest') {
      challenge = await verifyCancellationChallenge(trx, lookupSecret, {
        bookingId,
        guestEmail: booking.guest_email,
        ...guestAccess,
        intentId: existingIntent?.id || null,
      });
      if (!challenge) return { invalidChallenge: true };
      if (existingIntent) {
        await consumeCancellationChallenge(trx, challenge, existingIntent.id);
      }
      if (existingIntent?.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
        const payment = await loadLatestPayment(trx, bookingId);
        return successResult(existingIntent, booking, payment);
      }
      if (existingIntent?.status === CANCELLATION_INTENT_STATUS.FAILED) {
        return { terminalFailure: true, intent: existingIntent };
      }
    } else if (existingIntent?.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      const payment = await loadLatestPayment(trx, bookingId);
      return successResult(existingIntent, booking, payment);
    } else if (existingIntent?.status === CANCELLATION_INTENT_STATUS.FAILED) {
      return { terminalFailure: true, intent: existingIntent };
    }

    if (!existingIntent && booking.status !== 'confirmed') {
      throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Booking hiện không thể hủy.');
    }
    if (!existingIntent) {
      const { now } = await trx.select(trx.raw('clock_timestamp() as now')).first();
      if (new Date(booking.startsAt).getTime() - new Date(now).getTime() < CANCELLATION_WINDOW_MS) {
        throw new BookingError(422, 'CANCELLATION_TOO_CLOSE', 'Chỉ có thể hủy trước giờ chiếu ít nhất 120 phút.');
      }
    }

    const payment = await loadLatestPayment(trx, bookingId);
    if (!payment) {
      throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Booking chưa có giao dịch thanh toán.');
    }
    const intent = await createCancellationIntent(trx, {
      bookingId,
      paymentId: payment.id,
    });
    if (actor.type === 'guest' && !existingIntent) {
      await consumeCancellationChallenge(trx, challenge, intent.id);
    }
    return { booking, payment, intent };
  }).catch((error) => {
    throw mapTicketError(error);
  });
}

async function prepareOwnedCancellation(db, { bookingId, actor, guestAccess, lookupSecret, requestIp }) {
  if (actor.type === 'guest') {
    await applyCancellationVerificationRateLimits(db, lookupSecret, guestAccess, requestIp);
  }
  return db.transaction(async (trx) => {
    const booking = await lockCancellationBooking(trx, bookingId);
    if (!booking) throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
    assertActor(booking, actor);
    const tickets = await lockTickets(trx, bookingId);
    let intent = await trx('booking_cancellation_intents')
      .where({ booking_id: bookingId }).forUpdate().first();
    if (booking.status === 'cancelled' && !intent) {
      throw new BookingError(409, 'ALREADY_CANCELLED', 'Booking đã được hủy.');
    }
    let challenge;
    if (actor.type === 'guest') {
      challenge = await verifyCancellationChallenge(trx, lookupSecret, {
        bookingId, guestEmail: booking.guest_email, ...guestAccess, intentId: intent?.id || null,
      });
      if (!challenge) return { invalidChallenge: true };
    }
    if (!intent) {
      if (booking.status !== 'confirmed' || !tickets.length) {
        throw new BookingError(409, 'BOOKING_NOT_CANCELLABLE', 'Booking hoặc vé hiện không thể hủy.');
      }
      if (tickets.some((ticket) => ticket.status !== 'valid')) {
        throw new BookingError(409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được sử dụng, không thể hủy.');
      }
      const { now } = await trx.select(trx.raw('clock_timestamp() as now')).first();
      if (new Date(booking.startsAt).getTime() - new Date(now).getTime() < CANCELLATION_WINDOW_MS) {
        throw new BookingError(422, 'CANCELLATION_TOO_CLOSE', 'Chỉ có thể hủy trước giờ chiếu ít nhất 120 phút.');
      }
      [intent] = await trx('booking_cancellation_intents')
        .insert({ booking_id: bookingId, status: CANCELLATION_INTENT_STATUS.PREPARING, payment_owned: true })
        .returning('*');
    }
    if (challenge) await consumeCancellationChallenge(trx, challenge, intent.id);
    return { booking, intent };
  });
}

async function bindOwnedReservation(db, bookingId, intentId, reservation) {
  return db.transaction(async (trx) => {
    const booking = await lockCancellationBooking(trx, bookingId);
    if (!booking) throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Không tìm thấy booking.');
    await lockTickets(trx, bookingId);
    const intent = await trx('booking_cancellation_intents').where({ id: intentId, booking_id: bookingId })
      .forUpdate().first();
    if (!intent) throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Không tìm thấy yêu cầu hủy.');
    if (intent.status === CANCELLATION_INTENT_STATUS.PREPARING) {
      const [bound] = await trx('booking_cancellation_intents').where({ id: intentId })
        .update({
          status: CANCELLATION_INTENT_STATUS.REFUND_PENDING,
          payment_id: reservation.paymentId,
          refund_idempotency_key: `refund:${reservation.paymentId}`,
          reservation_version: reservation.reservationVersion,
          authoritative_amount_vnd: reservation.amountVnd,
        }).returning('*');
      return bound;
    }
    if (intent.authoritative_amount_vnd == null || intent.payment_id !== reservation.paymentId
      || intent.reservation_version !== reservation.reservationVersion
      || Number(intent.authoritative_amount_vnd) !== reservation.amountVnd) {
      throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Thông tin hoàn tiền không nhất quán.');
    }
    return intent;
  });
}

async function scheduleOwnedReconciliation(db, intentId) {
  await db('booking_cancellation_intents').where({ id: intentId })
    .whereIn('status', [CANCELLATION_INTENT_STATUS.PREPARING, CANCELLATION_INTENT_STATUS.REFUND_PENDING])
    .update({
      refund_reconcile_after: db.raw(
        "clock_timestamp() + LEAST(300, 10 * POWER(2, LEAST(refund_reconcile_attempts, 5))) * interval '1 second'",
      ),
    });
}

async function continueOwnedCancellation(db, paymentClient, bookingId, initialIntent) {
  let intent = initialIntent;
  const pending = { httpStatus: 202, data: { bookingId, cancellationStatus: 'refund_pending' }, notificationDue: false };
  try {
    if (!intent.payment_owned) {
      logger.warn({ event: 'cancellation_legacy_intent_quarantined' });
      await scheduleOwnedReconciliation(db, intent.id);
      return pending;
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.PREPARING) {
      const reservation = await paymentClient.reserve({ bookingId, intentId: intent.id });
      if (reservation.status === 'pending') {
        await scheduleOwnedReconciliation(db, intent.id);
        return pending;
      }
      intent = await bindOwnedReservation(db, bookingId, intent.id, reservation);
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      const booking = await db('bookings').where({ id: bookingId }).first('id');
      return successResult(intent, booking);
    }
    if (!intent.reservation_version || intent.authoritative_amount_vnd == null) {
      logger.warn({ event: 'cancellation_legacy_intent_quarantined' });
      await scheduleOwnedReconciliation(db, intent.id);
      return pending;
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.REFUNDED) {
      return await finalizeCancellation(db, bookingId, intent.id, { paymentOwned: true }) || pending;
    }
    const outcome = await paymentClient.refund({
      bookingId, intentId: intent.id, paymentId: intent.payment_id,
      amountVnd: Number(intent.authoritative_amount_vnd), reservationVersion: intent.reservation_version,
    });
    if (outcome.status !== 'refunded') {
      await scheduleOwnedReconciliation(db, intent.id);
      return pending;
    }
    const updated = await db('booking_cancellation_intents')
      .where({
        id: intent.id, status: CANCELLATION_INTENT_STATUS.REFUND_PENDING,
        payment_id: outcome.paymentId, reservation_version: outcome.reservationVersion,
        authoritative_amount_vnd: outcome.amountVnd,
      })
      .update({ status: CANCELLATION_INTENT_STATUS.REFUNDED, refund_id: outcome.refundId, refunded_at: outcome.refundedAt });
    if (!updated) {
      const current = await db('booking_cancellation_intents').where({ id: intent.id }).first();
      if (![CANCELLATION_INTENT_STATUS.REFUNDED, CANCELLATION_INTENT_STATUS.COMPLETED].includes(current?.status)) {
        throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Thông tin hoàn tiền đã thay đổi.');
      }
    }
    return await finalizeCancellation(db, bookingId, intent.id, { paymentOwned: true }) || pending;
  } catch (error) {
    await scheduleOwnedReconciliation(db, intent.id);
    logger.warn({ event: 'cancellation_owned_reconciliation_unconfirmed', ...safeErrorMetadata(error) });
    return pending;
  }
}

export async function deliverCancellationNotification(db, notifier, intentId, {
  allowLegacyPaymentRead = process.env.C10_PAYMENT_OWNERSHIP_ENABLED !== 'true',
} = {}) {
  if (!notifier?.configured) return false;
  const claimToken = randomUUID();
  const claim = await db.transaction(async (trx) => {
    const intent = await trx('booking_cancellation_intents as i')
      .join('bookings as b', 'b.id', 'i.booking_id')
      .leftJoin('users as u', 'u.id', 'b.user_id')
      .join('showtimes as st', 'st.id', 'b.showtime_id')
      .join('movies as m', 'm.id', 'st.movie_id')
      .where('i.id', intentId)
      .forUpdate('i')
      .first({
        intentId: 'i.id',
        status: 'i.status',
        paymentOwned: 'i.payment_owned',
        notificationStatus: 'i.notification_status',
        bookingReference: 'b.reference_code',
        guestEmail: 'b.guest_email',
        userEmail: 'u.email',
        movieTitle: 'm.title',
        amountVnd: 'i.authoritative_amount_vnd',
        paymentId: 'i.payment_id',
        completedAt: 'i.completed_at',
        payload: 'i.notification_payload',
        transport: 'i.notification_transport',
        attempts: 'i.notification_attempts',
        reconcileAfter: 'i.notification_reconcile_after',
      });
    if (!intent || intent.status !== CANCELLATION_INTENT_STATUS.COMPLETED) return null;
    if (intent.paymentOwned === allowLegacyPaymentRead) {
      logger.warn({ event: 'cancellation_notification_protocol_mismatch' });
      return null;
    }
    const now = new Date();
    const stale = intent.notificationStatus === 'processing'
      && intent.reconcileAfter && new Date(intent.reconcileAfter) <= now;
    const dueUnknown = intent.notificationStatus === 'unknown'
      && intent.reconcileAfter && new Date(intent.reconcileAfter) <= now;
    if ((stale || dueUnknown) && (intent.transport !== 'rest' || notifier.transport !== 'rest'
      || intent.attempts >= NOTIFICATION_MAX_ATTEMPTS || !intent.payload)) {
      await trx('booking_cancellation_intents').where({ id: intentId }).update({
        notification_status: 'unknown',
        notification_reconcile_after: null,
        notification_claim_token: null,
      });
      return null;
    }
    const retry = (dueUnknown || stale)
      && intent.transport === 'rest' && notifier.transport === 'rest'
      && intent.payload && intent.attempts < NOTIFICATION_MAX_ATTEMPTS;
    if (intent.notificationStatus !== 'pending' && !retry) return null;
    if (intent.transport && intent.transport !== notifier.transport) return null;
    if (!intent.payload && intent.amountVnd == null && allowLegacyPaymentRead) {
      const payment = await trx('payments').where({ id: intent.paymentId }).first('amount_vnd');
      intent.amountVnd = payment?.amount_vnd;
    }
    const payload = intent.payload || {
      email: intent.userEmail || intent.guestEmail,
      referenceCode: intent.bookingReference,
      movieTitle: intent.movieTitle,
      refundAmountVnd: intent.amountVnd == null ? null : Number(intent.amountVnd),
      cancelledAt: intent.completedAt instanceof Date && Number.isFinite(intent.completedAt.getTime())
        ? intent.completedAt.toISOString() : null,
    };
    if (!payload.email || !payload.referenceCode || !payload.movieTitle || !payload.cancelledAt
      || !Number.isSafeInteger(payload.refundAmountVnd) || payload.refundAmountVnd < 0) {
      await trx('booking_cancellation_intents').where({ id: intentId }).update({
        notification_status: 'unknown',
        notification_reconcile_after: null,
      });
      logger.warn({ event: 'cancellation_notification_invalid_payload' });
      return null;
    }
    await trx('booking_cancellation_intents')
      .where({ id: intent.intentId })
      .update({
        notification_status: 'processing',
        notification_attempts: trx.raw('notification_attempts + 1'),
        notification_payload: JSON.stringify(payload),
        notification_transport: notifier.transport,
        notification_claim_token: claimToken,
        notification_reconcile_after: trx.raw("clock_timestamp() + interval '90 seconds'"),
      });
    return { payload, attempts: intent.attempts + 1 };
  });
  if (!claim) return false;

  try {
    await notifier.sendCancellation(claim.payload, intentId);
    const updated = await db('booking_cancellation_intents')
      .where({ id: intentId, notification_status: 'processing', notification_claim_token: claimToken })
      .update({
        notification_status: 'sent',
        notification_sent_at: db.fn.now(),
        notification_reconcile_after: null,
        notification_claim_token: null,
      });
    if (updated !== 1) throw new Error('Cancellation notification claim changed');
    return true;
  } catch (error) {
    const retry = notifier.transport === 'rest'
      && error instanceof NotificationClientError
      && ['NOTIFICATION_DELIVERY_UNCONFIRMED', 'NOTIFICATION_RATE_LIMITED'].includes(error.code)
      && claim.attempts < NOTIFICATION_MAX_ATTEMPTS;
    await db('booking_cancellation_intents')
      .where({ id: intentId, notification_status: 'processing', notification_claim_token: claimToken })
      .update({
        notification_status: 'unknown',
        notification_reconcile_after: retry
          ? db.raw("clock_timestamp() + LEAST(300, 30 * POWER(2, LEAST(notification_reconcile_attempts, 4))) * interval '1 second'")
          : null,
        notification_reconcile_attempts: db.raw('notification_reconcile_attempts + 1'),
        notification_claim_token: null,
      });
    logger.warn(
      { event: 'cancellation_notification_unconfirmed', ...safeErrorMetadata(error) },
      'cancellation notification outcome is unknown',
    );
    return false;
  }
}

async function notifySafely(db, notifier, intentId, options) {
  if (!notifier?.configured) return;
  try {
    await deliverCancellationNotification(db, notifier, intentId, options);
  } catch (error) {
    logger.warn({ event: 'cancellation_notification_recovery_failed', ...safeErrorMetadata(error) });
  }
}

export function createCancellationProcessor(
  db,
  refundClient,
  {
    lookupSecret = process.env.TICKET_LOOKUP_SECRET,
    notifier,
  } = {},
) {
  if (!db || typeof refundClient?.refund !== 'function') {
    throw new BookingError(503, 'CANCELLATION_UNAVAILABLE', 'Dịch vụ hủy vé chưa được cấu hình.');
  }
  if (typeof refundClient.reserve === 'function') {
    return async function cancelBookingOwned({ bookingId, actor, guestAccess = {}, requestIp }) {
      bookingId = bookingId.toLowerCase();
      if (actor.type === 'guest') assertCancellationLookupSecret(lookupSecret);
      const prepared = await prepareOwnedCancellation(db, {
        bookingId, actor, guestAccess, lookupSecret, requestIp,
      });
      if (prepared.invalidChallenge) {
        throw new BookingError(400, 'INVALID_OR_EXPIRED_CODE', 'Mã xác minh không đúng hoặc đã hết hạn.');
      }
      if (prepared.intent.status === CANCELLATION_INTENT_STATUS.FAILED) {
        throw new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.');
      }
      if (prepared.intent.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
        const result = successResult(prepared.intent, prepared.booking);
        if (prepared.intent.reservation_version) {
          await notifySafely(db, notifier, prepared.intent.id, { allowLegacyPaymentRead: false });
        }
        return result;
      }
      const result = await continueOwnedCancellation(db, refundClient, bookingId, prepared.intent);
      if (result.httpStatus === 200) {
        await notifySafely(db, notifier, prepared.intent.id, { allowLegacyPaymentRead: false });
      }
      return result;
    };
  }
  return async function cancelBooking({ bookingId, actor, guestAccess = {}, requestIp }) {
    if (actor.type === 'guest') assertCancellationLookupSecret(lookupSecret);
    const prepared = await prepareCancellation(db, {
      bookingId,
      actor,
      guestAccess,
      lookupSecret,
      requestIp,
    });
    if (prepared.invalidChallenge) {
      throw new BookingError(400, 'INVALID_OR_EXPIRED_CODE', 'Mã xác minh không đúng hoặc đã hết hạn.');
    }
    if (prepared.terminalFailure) {
      throw new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.');
    }
    if (prepared.httpStatus === 200) {
      await notifySafely(db, notifier, prepared.intentId);
      return prepared;
    }

    if (prepared.intent.status === CANCELLATION_INTENT_STATUS.REFUNDED) {
      const completed = await finalizeCancellation(db, bookingId, prepared.intent.id);
      if (completed) {
        await notifySafely(db, notifier, prepared.intent.id);
        return completed;
      }
    }

    let outcome;
    try {
      outcome = await refundClient.refund({
        paymentId: prepared.intent.payment_id,
        bookingId,
        amountVnd: Number(prepared.payment.amount_vnd),
        idempotencyKey: prepared.intent.refund_idempotency_key,
      });
    } catch (error) {
      if (error instanceof PaymentRefundError && error.definitive) {
        await markRefundFailed(db, prepared.intent.id);
        throw new BookingError(422, 'REFUND_FAILED', 'Hoàn tiền bị từ chối dứt khoát.');
      }
      await markRefundPending(db, prepared.intent.id);
      logger.warn(
        { event: 'cancellation_refund_unconfirmed', ...safeErrorMetadata(error) },
        'cancellation refund outcome is unknown',
      );
      return {
        httpStatus: 202,
        data: { bookingId, cancellationStatus: 'refund_pending' },
        notificationDue: false,
      };
    }

    if (outcome.status === 'pending') {
      await markRefundPending(db, prepared.intent.id, outcome.refundId);
      return {
        httpStatus: 202,
        data: { bookingId, cancellationStatus: 'refund_pending' },
        notificationDue: false,
      };
    }

    const completed = await finalizeCancellation(db, bookingId, prepared.intent.id);
    if (!completed) {
      await markRefundPending(db, prepared.intent.id, outcome.refundId);
      return {
        httpStatus: 202,
        data: { bookingId, cancellationStatus: 'refund_pending' },
        notificationDue: false,
      };
    }
    await notifySafely(db, notifier, prepared.intent.id);
    return completed;
  };
}

export async function reconcilePendingCancellations(
  db,
  refundClient,
  { limit = 25 } = {},
) {
  if (typeof refundClient?.reserve === 'function') {
    const intents = await db('booking_cancellation_intents')
      .whereIn('status', [
        CANCELLATION_INTENT_STATUS.PREPARING,
        CANCELLATION_INTENT_STATUS.REFUND_PENDING,
        CANCELLATION_INTENT_STATUS.REFUNDED,
      ])
      .where((query) => query.whereNull('refund_reconcile_after').orWhere('refund_reconcile_after', '<=', db.fn.now()))
      .orderByRaw('COALESCE(??, ??) ASC', ['refund_reconcile_after', 'created_at'])
      .orderBy('id').limit(limit).select('*');
    let reconciled = 0;
    for (const intent of intents) {
      try {
        const claimed = await db('booking_cancellation_intents').where({ id: intent.id, status: intent.status })
          .where((query) => query.whereNull('refund_reconcile_after').orWhere('refund_reconcile_after', '<=', db.fn.now()))
          .update({
            refund_reconcile_after: db.raw(
              "clock_timestamp() + LEAST(300, 60 * POWER(2, LEAST(refund_reconcile_attempts, 3))) * interval '1 second'",
            ),
            refund_reconcile_attempts: db.raw('LEAST(refund_reconcile_attempts + 1, 1000000)'),
          });
        if (claimed !== 1) continue;
        const result = await continueOwnedCancellation(db, refundClient, intent.booking_id, intent);
        if (result.httpStatus === 200) reconciled += 1;
      } catch (error) {
        logger.warn({ event: 'cancellation_owned_reconciliation_failed', ...safeErrorMetadata(error) });
      }
    }
    return { reconciled };
  }
  const ownedPending = await db('booking_cancellation_intents')
    .where({ payment_owned: true })
    .whereIn('status', [
      CANCELLATION_INTENT_STATUS.PREPARING,
      CANCELLATION_INTENT_STATUS.REFUND_PENDING,
      CANCELLATION_INTENT_STATUS.REFUNDED,
    ]).first('id');
  if (ownedPending) logger.warn({ event: 'cancellation_owned_legacy_runtime_blocked' });
  const intents = await db('booking_cancellation_intents as i')
    .join('payments as p', 'p.id', 'i.payment_id')
    .where('i.payment_owned', false)
    .whereIn('i.status', [CANCELLATION_INTENT_STATUS.REFUND_PENDING, CANCELLATION_INTENT_STATUS.REFUNDED])
    .where((query) => query.whereNull('i.refund_reconcile_after').orWhere('i.refund_reconcile_after', '<=', db.fn.now()))
    .orderByRaw('COALESCE(??, ??) ASC', ['i.refund_reconcile_after', 'i.created_at'])
    .orderBy('i.id')
    .limit(limit)
    .select({
      intentId: 'i.id',
      bookingId: 'i.booking_id',
      paymentId: 'i.payment_id',
      idempotencyKey: 'i.refund_idempotency_key',
      amountVnd: 'p.amount_vnd',
      status: 'i.status',
    });
  let reconciled = 0;
  for (const intent of intents) {
    try {
      const claimed = await db('booking_cancellation_intents')
        .where({ id: intent.intentId, payment_owned: false })
        .whereIn('status', [CANCELLATION_INTENT_STATUS.REFUND_PENDING, CANCELLATION_INTENT_STATUS.REFUNDED])
        .where((query) => query.whereNull('refund_reconcile_after').orWhere('refund_reconcile_after', '<=', db.fn.now()))
        .update({
          refund_reconcile_after: db.raw(
            "clock_timestamp() + LEAST(300, 60 * POWER(2, LEAST(refund_reconcile_attempts, 3))) * interval '1 second'",
          ),
          refund_reconcile_attempts: db.raw('LEAST(refund_reconcile_attempts + 1, 1000000)'),
        });
      if (claimed !== 1) continue;
      if (intent.status === CANCELLATION_INTENT_STATUS.REFUNDED) {
        if (await finalizeCancellation(db, intent.bookingId, intent.intentId)) reconciled += 1;
        continue;
      }
      const outcome = await refundClient.refund({
        paymentId: intent.paymentId,
        bookingId: intent.bookingId,
        amountVnd: Number(intent.amountVnd),
        idempotencyKey: intent.idempotencyKey,
      });
      if (outcome.status === 'refunded') {
        const completed = await finalizeCancellation(db, intent.bookingId, intent.intentId);
        if (completed) {
          reconciled += 1;
        } else {
          await markRefundPending(db, intent.intentId, outcome.refundId);
        }
      } else {
        await markRefundPending(db, intent.intentId, outcome.refundId);
      }
    } catch (error) {
      try {
        if (error instanceof PaymentRefundError && error.definitive) {
          await markRefundFailed(db, intent.intentId);
        }
      } catch (updateError) {
        logger.warn({ event: 'cancellation_reconciliation_update_failed', ...safeErrorMetadata(updateError) });
      }
      logger.warn({ event: 'cancellation_reconciliation_unconfirmed', ...safeErrorMetadata(error) });
    }
  }

  return { reconciled };
}

export async function reconcileCancellationNotifications(db, notifier, { limit = 25 } = {}) {
  if (!notifier?.configured) return;
  const query = db('booking_cancellation_intents')
    .where({ status: CANCELLATION_INTENT_STATUS.COMPLETED })
    .whereIn('notification_status', ['pending', 'unknown', 'processing'])
    .where((query) => query
      .where((pending) => pending.where({ notification_status: 'pending' }).whereNull('notification_reconcile_after'))
      .orWhere('notification_reconcile_after', '<=', db.fn.now()))
    .orderByRaw('COALESCE(??, ??) ASC', ['notification_reconcile_after', 'completed_at'])
    .orderBy('id')
    .limit(limit);
  if (process.env.C10_PAYMENT_OWNERSHIP_ENABLED === 'true') {
    query.where({ payment_owned: true }).whereNotNull('reservation_version');
  } else {
    query.where({ payment_owned: false });
  }
  const notifications = await query.select(['id']);
  for (const intent of notifications) {
    await notifySafely(db, notifier, intent.id);
  }
}
