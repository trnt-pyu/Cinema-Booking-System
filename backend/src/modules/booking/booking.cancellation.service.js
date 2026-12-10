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
import { logger, safeErrorMetadata } from '../../config/security-logger.js';

const CANCELLATION_WINDOW_MS = 120 * 60 * 1000;
const REFUND_RETRY_MS = 5000;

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
      throw new BookingError(403, 'INVALID_BOOKING_ACCESS', 'Bạn không có quyền hủy booking này.');
    }
    return;
  }
  if (actor.type !== 'guest' || booking.user_id) {
    throw new BookingError(403, 'INVALID_BOOKING_ACCESS', 'Bạn không có quyền hủy booking này.');
  }
}

function successResult(intent, booking, payment) {
  return {
    httpStatus: 200,
    data: {
      bookingId: booking.id,
      status: 'cancelled',
      paymentStatus: 'refunded',
      refundedAt: new Date(intent.refunded_at || payment.refunded_at).toISOString(),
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

async function finalizeCancellation(db, bookingId, intentId) {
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
    if (intent.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      const payment = await loadLatestPayment(trx, bookingId);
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

    const payment = await trx('payments')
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
    .where({ id: intentId, status: CANCELLATION_INTENT_STATUS.REFUND_PENDING })
    .update({
      refund_id: refundId,
      refund_reconcile_after: db.raw(`clock_timestamp() + interval '${REFUND_RETRY_MS} milliseconds'`),
      refund_reconcile_attempts: db.raw('refund_reconcile_attempts + 1'),
    });
}

async function markRefundFailed(db, intentId) {
  const updated = await db.transaction(async (trx) => {
    const intent = await trx('booking_cancellation_intents')
      .where({ id: intentId })
      .forUpdate()
      .first(['id', 'status']);
    if (!intent) return 0;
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
    if (booking.status === 'cancelled' && !existingIntent) {
      throw new BookingError(409, 'ALREADY_CANCELLED', 'Booking đã được hủy.');
    }
    if (actor.type === 'guest') {
      const challenge = await verifyCancellationChallenge(trx, lookupSecret, {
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
      const challenge = await verifyCancellationChallenge(trx, lookupSecret, {
        bookingId,
        guestEmail: booking.guest_email,
        ...guestAccess,
      });
      if (!challenge) return { invalidChallenge: true };
      await consumeCancellationChallenge(trx, challenge, intent.id);
    }
    return { booking, payment, intent };
  }).catch((error) => {
    throw mapTicketError(error);
  });
}

export async function deliverCancellationNotification(db, notifier, intentId) {
  if (!notifier?.configured) return false;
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
        notificationStatus: 'i.notification_status',
        bookingReference: 'b.reference_code',
        guestEmail: 'b.guest_email',
        userEmail: 'u.email',
        movieTitle: 'm.title',
        amountVnd: 'b.total_amount_vnd',
        completedAt: 'i.completed_at',
      });
    if (
      !intent
      || intent.status !== CANCELLATION_INTENT_STATUS.COMPLETED
      || intent.notificationStatus === 'sent'
      || !['pending', 'unknown'].includes(intent.notificationStatus)
    ) {
      return null;
    }
    await trx('booking_cancellation_intents')
      .where({ id: intent.intentId })
      .update({
        notification_status: 'processing',
        notification_attempts: trx.raw('notification_attempts + 1'),
        notification_reconcile_after: null,
      });
    return {
      ...intent,
      email: intent.userEmail || intent.guestEmail,
      completedAt: new Date(intent.completedAt).toISOString(),
    };
  });
  if (!claim || !claim.email) return false;

  try {
    await notifier.sendCancellation({
      email: claim.email,
      referenceCode: claim.bookingReference,
      movieTitle: claim.movieTitle,
      refundAmountVnd: Number(claim.amountVnd),
      cancelledAt: claim.completedAt,
    }, claim.intentId);
    await db('booking_cancellation_intents')
      .where({ id: claim.intentId, notification_status: 'processing' })
      .update({
        notification_status: 'sent',
        notification_sent_at: db.fn.now(),
        notification_reconcile_after: null,
      });
    return true;
  } catch (error) {
    await db('booking_cancellation_intents')
      .where({ id: claim.intentId, notification_status: 'processing' })
      .update({
        notification_status: 'unknown',
        notification_reconcile_after: db.raw("clock_timestamp() + interval '30 seconds'"),
        notification_reconcile_attempts: db.raw('notification_reconcile_attempts + 1'),
      });
    logger.warn(
      { event: 'cancellation_notification_unconfirmed', ...safeErrorMetadata(error) },
      'cancellation notification outcome is unknown',
    );
    return false;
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
      if (notifier) await deliverCancellationNotification(db, notifier, prepared.intentId);
      return prepared;
    }

    if (prepared.intent.status === CANCELLATION_INTENT_STATUS.REFUNDED) {
      const completed = await finalizeCancellation(db, bookingId, prepared.intent.id);
      if (completed) {
        if (notifier) await deliverCancellationNotification(db, notifier, prepared.intent.id);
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
    if (notifier) await deliverCancellationNotification(db, notifier, prepared.intent.id);
    return completed;
  };
}

export async function reconcilePendingCancellations(
  db,
  refundClient,
  notifier,
  { limit = 25 } = {},
) {
  const intents = await db('booking_cancellation_intents as i')
    .join('payments as p', 'p.id', 'i.payment_id')
    .where({ 'i.status': CANCELLATION_INTENT_STATUS.REFUND_PENDING })
    .whereNotNull('i.refund_reconcile_after')
    .andWhere('i.refund_reconcile_after', '<=', db.fn.now())
    .orderBy('i.refund_reconcile_after', 'asc')
    .limit(limit)
    .select({
      intentId: 'i.id',
      bookingId: 'i.booking_id',
      paymentId: 'i.payment_id',
      idempotencyKey: 'i.refund_idempotency_key',
      amountVnd: 'p.amount_vnd',
    });
  let reconciled = 0;
  for (const intent of intents) {
    try {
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
          await deliverCancellationNotification(db, notifier, intent.intentId);
        } else {
          await markRefundPending(db, intent.intentId, outcome.refundId);
        }
      } else {
        await markRefundPending(db, intent.intentId, outcome.refundId);
      }
    } catch (error) {
      if (error instanceof PaymentRefundError && error.definitive) {
        await markRefundFailed(db, intent.intentId);
      } else {
        await markRefundPending(db, intent.intentId);
        logger.warn(
          { event: 'cancellation_reconciliation_unconfirmed', ...safeErrorMetadata(error) },
          'cancellation reconciliation outcome is unknown',
        );
      }
    }
  }

  if (notifier?.configured) {
    const notifications = await db('booking_cancellation_intents')
      .whereIn('notification_status', ['pending', 'unknown'])
      .whereNotNull('notification_reconcile_after')
      .andWhere('notification_reconcile_after', '<=', db.fn.now())
      .orderBy('notification_reconcile_after', 'asc')
      .limit(limit)
      .select(['id']);
    for (const intent of notifications) {
      await deliverCancellationNotification(db, notifier, intent.id);
    }
  }
  return { reconciled };
}
