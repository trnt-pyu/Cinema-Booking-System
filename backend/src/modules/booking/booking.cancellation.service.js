import { BookingError } from './booking.service.js';
import {
  createCancellationIntent,
  TicketServiceError,
} from '../ticket/ticket.service.js';
import {
  applyCancellationVerificationRateLimits,
  verifyCancellationChallenge,
  TicketLookupError,
} from '../ticket/ticket.lookup.service.js';
import { CANCELLATION_INTENT_STATUS } from '../ticket/ticket.contract.js';
import { PaymentRefundError } from './payment-refund.client.js';
import { logger, safeErrorMetadata } from '../../config/security-logger.js';

const CANCELLATION_WINDOW_MS = 120 * 60 * 1000;
const INTENT_COLUMNS = [
  'id',
  'booking_id',
  'payment_id',
  'refund_idempotency_key',
  'status',
  'refund_id',
  'refunded_at',
  'created_at',
  'completed_at',
  'notification_idempotency_key',
  'notification_status',
  'notification_attempts',
  'notification_sent_at',
];

function cancellationError(status, code, message) {
  throw new BookingError(status, code, message);
}

function bookingNotificationContext(booking, intent) {
  return {
    intentId: intent.id,
    email: booking.user_email || booking.guest_email,
    referenceCode: booking.reference_code,
    movieTitle: booking.movie_title,
    refundAmountVnd: Number(booking.total_amount_vnd),
    cancelledAt: intent.completed_at,
    idempotencyKey: intent.notification_idempotency_key,
  };
}

function completedResponse(booking, intent) {
  return {
    httpStatus: 200,
    data: {
      bookingId: booking.id,
      status: 'cancelled',
      paymentStatus: 'refunded',
      refundedAt: new Date(intent.refunded_at).toISOString(),
    },
    notification: bookingNotificationContext(booking, intent),
    notificationDue: intent.notification_status === 'pending' && Boolean(intent.notification_idempotency_key),
  };
}

function normalizeTicketError(error) {
  if (!(error instanceof TicketServiceError)) return error;
  const mapping = {
    BOOKING_NOT_FOUND: [404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.'],
    BOOKING_NOT_CONFIRMED: [409, 'BOOKING_NOT_CANCELLABLE', 'Booking không thể hủy trong trạng thái hiện tại.'],
    TICKET_NOT_ISSUED: [409, 'TICKET_NOT_FOUND', 'Booking chưa có vé để hủy.'],
    TICKET_ALREADY_CHECKED_IN: [409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được sử dụng hoặc hủy.'],
    PAYMENT_NOT_REFUNDABLE: [409, 'PAYMENT_NOT_REFUNDABLE', 'Giao dịch thanh toán không thể hoàn tiền.'],
    PAYMENT_NOT_FOUND: [409, 'PAYMENT_NOT_REFUNDABLE', 'Không tìm thấy giao dịch thanh toán để hoàn tiền.'],
    CANCELLATION_IN_PROGRESS: [409, 'CANCELLATION_IN_PROGRESS', 'Yêu cầu hủy đang được xử lý.'],
  };
  const mapped = mapping[error.code];
  if (mapped) return new BookingError(...mapped);
  return new BookingError(
    error.code === 'CANCELLATION_PAYMENT_STATE_MISMATCH' ? 409 : 503,
    error.code,
    error.message,
  );
}

async function loadLockedBooking(trx, bookingId) {
  return trx('bookings as b')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .join('showtimes as sh', 'sh.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .where('b.id', bookingId)
    .forUpdate('b')
    .first({
      id: 'b.id',
      userId: 'b.user_id',
      guestEmail: 'b.guest_email',
      userEmail: 'u.email',
      referenceCode: 'b.reference_code',
      status: 'b.status',
      totalAmountVnd: 'b.total_amount_vnd',
      startsAt: 'sh.starts_at',
      movieTitle: 'm.title',
    });
}

async function loadIntent(trx, bookingId) {
  return trx('booking_cancellation_intents')
    .where({ booking_id: bookingId })
    .forUpdate()
    .first(INTENT_COLUMNS);
}

function assertActorAccess(booking, actor) {
  if (actor?.type === 'customer') {
    if (!booking.user_id || booking.user_id.toLowerCase() !== actor.userId.toLowerCase()) {
      cancellationError(403, 'INVALID_BOOKING_ACCESS', 'Bạn không sở hữu booking này.');
    }
    return;
  }
  if (booking.user_id) {
    cancellationError(403, 'INVALID_BOOKING_ACCESS', 'Booking Customer phải được hủy bằng tài khoản đăng nhập.');
  }
}

async function selectPayment(trx, bookingId) {
  return trx('payments')
    .where({ booking_id: bookingId })
    .whereIn('status', ['succeeded', 'refunded'])
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .first(['id', 'status', 'amount_vnd', 'refunded_at']);
}

async function bindGuestCancellationChallenge(trx, guestAccess, bookingId, intentId, {
  requireFresh = false,
} = {}) {
  const consumed = await trx('ticket_lookup_challenges')
    .where({
      id: guestAccess.lookupId,
      booking_id: bookingId,
      used_at: null,
    })
    .update({
      used_at: trx.fn.now(),
      cancellation_intent_id: intentId,
    });
  if (requireFresh && consumed !== 1) {
    cancellationError(400, 'INVALID_OR_EXPIRED_CODE', 'Mã xác minh không đúng hoặc đã hết hạn.');
  }
}

export async function createCancellationIntentForBooking(database, {
  bookingId,
  actor,
  guestAccess,
  ip,
  ticketLookupSecret,
}) {
  if (!actor || (actor.type !== 'customer' && actor.type !== 'guest')) {
    cancellationError(401, 'UNAUTHORIZED', 'Thiếu thông tin xác thực.');
  }
  if (actor.type === 'guest') {
    try {
      await applyCancellationVerificationRateLimits(
        database,
        ticketLookupSecret,
        guestAccess.lookupId,
        ip,
      );
    } catch (error) {
      if (error instanceof TicketLookupError) {
        const unavailable = error.code === 'LOOKUP_UNAVAILABLE';
        cancellationError(
          unavailable ? 503 : error.status,
          unavailable ? 'CANCELLATION_UNAVAILABLE' : error.code,
          'Yêu cầu xác minh không hợp lệ.',
        );
      }
      throw error;
    }
  }

  const result = await database.transaction(async (trx) => {
    const booking = await loadLockedBooking(trx, bookingId);
    if (!booking) cancellationError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
    booking.user_id = booking.userId;
    booking.guest_email = booking.guestEmail;
    booking.user_email = booking.userEmail;
    booking.reference_code = booking.referenceCode;
    booking.total_amount_vnd = booking.totalAmountVnd;
    booking.movie_title = booking.movieTitle;

    assertActorAccess(booking, actor);

    const existing = await loadIntent(trx, booking.id);
    if (actor.type === 'guest') {
      let verified;
      try {
        verified = await verifyCancellationChallenge(trx, {
          lookupId: guestAccess.lookupId,
          code: guestAccess.code,
          bookingId: booking.id,
          guestEmail: booking.guest_email,
          secret: ticketLookupSecret,
          cancellationIntentId: existing?.id,
        });
      } catch (error) {
        if (error instanceof TicketLookupError) {
          const unavailable = error.code === 'LOOKUP_UNAVAILABLE';
          cancellationError(
            unavailable ? 503 : error.status,
            unavailable ? 'CANCELLATION_UNAVAILABLE' : error.code,
            'Mã xác minh không đúng hoặc đã hết hạn.',
          );
        }
        throw error;
      }
      if (!verified) return { invalidCode: true };
    }

    if (existing?.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      if (!existing.refunded_at) {
        cancellationError(503, 'CANCELLATION_UNAVAILABLE', 'Trạng thái hủy không nhất quán.');
      }
      if (actor.type === 'guest') {
        await bindGuestCancellationChallenge(trx, guestAccess, booking.id, existing.id);
      }
      return {
        completed: true,
        completedNow: false,
        booking,
        intent: existing,
      };
    }
    if (existing?.status === CANCELLATION_INTENT_STATUS.FAILED) {
      if (actor.type === 'guest') {
        await bindGuestCancellationChallenge(trx, guestAccess, booking.id, existing.id);
      }
      return { failed: true, booking, intent: existing };
    }
    if (existing) {
      if (actor.type === 'guest') {
        await bindGuestCancellationChallenge(trx, guestAccess, booking.id, existing.id);
      }
      return { booking, intent: existing, alreadyPending: true };
    }
    if (booking.status === 'cancelled') {
      cancellationError(409, 'ALREADY_CANCELLED', 'Booking đã được hủy.');
    }
    if (booking.status !== 'confirmed') {
      cancellationError(409, 'BOOKING_NOT_CANCELLABLE', 'Booking không thể hủy trong trạng thái hiện tại.');
    }

    const { now } = await trx.select(trx.raw('clock_timestamp() as now')).first();
    if (new Date(booking.startsAt).getTime() - new Date(now).getTime() < CANCELLATION_WINDOW_MS) {
      cancellationError(
        422,
        'CANCELLATION_TOO_CLOSE',
        'Chỉ được hủy trước giờ chiếu ít nhất 120 phút.',
      );
    }

    const payment = await selectPayment(trx, booking.id);
    if (!payment) {
      cancellationError(409, 'PAYMENT_NOT_REFUNDABLE', 'Booking chưa có giao dịch thanh toán đủ điều kiện.');
    }
    let intent;
    try {
      intent = await createCancellationIntent(trx, {
        bookingId: booking.id,
        paymentId: payment.id,
      });
    } catch (error) {
      throw normalizeTicketError(error);
    }
    if (actor.type === 'guest') {
      await bindGuestCancellationChallenge(
        trx,
        guestAccess,
        booking.id,
        intent.id,
        { requireFresh: true },
      );
    }
    return { booking, intent, payment };
  });

  if (result.invalidCode) {
    cancellationError(400, 'INVALID_OR_EXPIRED_CODE', 'Mã xác minh không đúng hoặc đã hết hạn.');
  }
  return result;
}

export async function markCancellationRefundFailed(database, bookingId, intentId) {
  await database.transaction(async (trx) => {
    await trx('bookings').where({ id: bookingId }).forUpdate().first('id');
    const intent = await trx('booking_cancellation_intents')
      .where({ id: intentId, booking_id: bookingId })
      .forUpdate()
      .first(['id', 'status']);
    if (intent?.status === CANCELLATION_INTENT_STATUS.REFUND_PENDING) {
      await trx('booking_cancellation_intents')
        .where({ id: intent.id, status: CANCELLATION_INTENT_STATUS.REFUND_PENDING })
        .update({
          status: CANCELLATION_INTENT_STATUS.FAILED,
          refund_id: null,
        });
    }
  });
}

export async function completeCancellation(database, {
  bookingId,
  intentId,
  refundId,
  refundedAt,
}) {
  return database.transaction(async (trx) => {
    const booking = await loadLockedBooking(trx, bookingId);
    if (!booking) cancellationError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
    const intent = await loadIntent(trx, bookingId);
    if (!intent || intent.id !== intentId) {
      cancellationError(409, 'CANCELLATION_PAYMENT_MISMATCH', 'Intent hủy không khớp.');
    }
    if (intent.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      return {
        completedNow: false,
        booking: {
          ...booking,
          user_email: booking.userEmail,
          guest_email: booking.guestEmail,
          reference_code: booking.referenceCode,
          total_amount_vnd: booking.totalAmountVnd,
          movie_title: booking.movieTitle,
        },
        intent,
      };
    }
    if (
      ![
        CANCELLATION_INTENT_STATUS.REFUND_PENDING,
        CANCELLATION_INTENT_STATUS.REFUNDED,
      ].includes(intent.status)
      || booking.status !== 'confirmed'
    ) {
      cancellationError(409, 'CANCELLATION_PAYMENT_MISMATCH', 'Trạng thái hủy không thể hoàn tất.');
    }

    const tickets = await trx('tickets')
      .where({ booking_id: bookingId })
      .forUpdate()
      .orderBy('id', 'asc')
      .select(['id', 'status']);
    if (tickets.length === 0 || tickets.some((ticket) => ticket.status !== 'valid')) {
      cancellationError(409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được sử dụng hoặc hủy.');
    }

    const seats = await trx('booking_seats as bs')
      .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
      .where('bs.booking_id', bookingId)
      .forUpdate('ss')
      .orderBy('ss.id', 'asc')
      .select(['ss.id', 'ss.status']);
    if (
      seats.length === 0
      || seats.length !== tickets.length
      || seats.some((seat) => seat.status !== 'sold')
    ) {
      cancellationError(409, 'BOOKING_SEAT_STATE_MISMATCH', 'Trạng thái ghế không thể giải phóng.');
    }

    const ticketIds = tickets.map((ticket) => ticket.id);
    const seatIds = seats.map((seat) => seat.id);
    const ticketUpdated = await trx('tickets')
      .whereIn('id', ticketIds)
      .where({ status: 'valid' })
      .update({ status: 'cancelled' });
    const seatUpdated = await trx('showtime_seats')
      .whereIn('id', seatIds)
      .where({ status: 'sold' })
      .update({
        status: 'available',
        hold_expires_at: null,
        held_by_booking_id: null,
      });
    const bookingUpdated = await trx('bookings')
      .where({ id: bookingId, status: 'confirmed' })
      .update({ status: 'cancelled', updated_at: trx.fn.now() });
    if (
      ticketUpdated !== tickets.length
      || seatUpdated !== seats.length
      || bookingUpdated !== 1
    ) {
      cancellationError(409, 'BOOKING_STATE_CONFLICT', 'Trạng thái booking thay đổi khi hoàn tất hủy.');
    }

    const [completedIntent] = await trx('booking_cancellation_intents')
      .where({ id: intent.id, booking_id: bookingId })
      .update({
        status: CANCELLATION_INTENT_STATUS.COMPLETED,
        refund_id: refundId,
        refunded_at: refundedAt,
        completed_at: trx.fn.now(),
        notification_idempotency_key: `cancellation:${intent.id}`,
        notification_status: 'pending',
      })
      .returning(INTENT_COLUMNS);

    const normalizedBooking = {
      ...booking,
      user_email: booking.userEmail,
      guest_email: booking.guestEmail,
      reference_code: booking.referenceCode,
      total_amount_vnd: booking.totalAmountVnd,
      movie_title: booking.movieTitle,
    };
    return { completedNow: true, booking: normalizedBooking, intent: completedIntent };
  });
}

async function continueCancellation(database, refundClient, started) {
  if (started.failed) {
    cancellationError(
      422,
      'REFUND_FAILED',
      'Hoàn tiền đã bị từ chối dứt khoát. Booking vẫn giữ nguyên để khách sử dụng.',
    );
  }
  if (started.completed) {
    return completedResponse(started.booking, started.intent);
  }

  let refund;
  try {
    refund = await refundClient.refund({
      paymentId: started.intent.payment_id,
      bookingId: started.booking.id,
      amountVnd: Number(started.booking.total_amount_vnd),
      idempotencyKey: started.intent.refund_idempotency_key,
    });
  } catch (error) {
    if (error instanceof PaymentRefundError && error.definitive) {
      await markCancellationRefundFailed(database, started.booking.id, started.intent.id);
      cancellationError(422, 'REFUND_FAILED', 'Hoàn tiền đã bị từ chối dứt khoát.');
    }
    if (!(error instanceof PaymentRefundError)) {
      logger.error({
        event: 'cancellation_refund_outcome_unknown',
        intentId: started.intent.id,
        ...safeErrorMetadata(error),
      });
    }
    return {
      httpStatus: 202,
      data: {
        bookingId: started.booking.id,
        cancellationStatus: CANCELLATION_INTENT_STATUS.REFUND_PENDING,
      },
      notificationDue: false,
    };
  }

  if (refund.status !== 'refunded') {
    return {
      httpStatus: 202,
      data: {
        bookingId: started.booking.id,
        cancellationStatus: CANCELLATION_INTENT_STATUS.REFUND_PENDING,
      },
      notificationDue: false,
    };
  }

  const completed = await completeCancellation(database, {
    bookingId: started.booking.id,
    intentId: started.intent.id,
    refundId: refund.refundId,
    refundedAt: refund.refundedAt,
  });
  return {
    ...completedResponse(completed.booking, completed.intent),
    notificationDue: completed.intent.notification_status === 'pending',
  };
}

export async function processBookingCancellation(database, refundClient, options) {
  const started = await createCancellationIntentForBooking(database, options);
  return continueCancellation(database, refundClient, started);
}

async function claimRecovery(database, intentId, kind) {
  const after = `${kind}_reconcile_after`;
  const attempts = `${kind}_reconcile_attempts`;
  const query = database('booking_cancellation_intents')
    .where({ id: intentId })
    .where((builder) => builder.whereNull(after).orWhere(after, '<=', database.fn.now()));
  if (kind === 'refund') {
    query.whereIn('status', [CANCELLATION_INTENT_STATUS.REFUND_PENDING, CANCELLATION_INTENT_STATUS.REFUNDED]);
  } else {
    query.where({ status: CANCELLATION_INTENT_STATUS.COMPLETED, notification_status: 'pending' });
  }
  return query.update({
    [after]: database.raw(
      "NOW() + LEAST(300, 10 * POWER(2, LEAST(??, 5))) * INTERVAL '1 second'",
      [attempts],
    ),
    [attempts]: database.raw('LEAST(?? + 1, 1000000)', [attempts]),
  });
}

export async function reconcilePendingCancellations(
  database,
  refundClient,
  { limit = 20, bookingIds = null } = {},
) {
  const query = database('booking_cancellation_intents as ci')
    .join('bookings as b', 'b.id', 'ci.booking_id')
    .join('showtimes as sh', 'sh.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .whereIn('ci.status', [
      CANCELLATION_INTENT_STATUS.REFUND_PENDING,
      CANCELLATION_INTENT_STATUS.REFUNDED,
    ])
    .where((builder) => builder.whereNull('ci.refund_reconcile_after')
      .orWhere('ci.refund_reconcile_after', '<=', database.fn.now()));
  if (bookingIds) query.whereIn('ci.booking_id', bookingIds);
  const intents = await query
    .orderByRaw('COALESCE(??, ??) ASC', ['ci.refund_reconcile_after', 'ci.created_at'])
    .orderBy('ci.id', 'asc')
    .limit(limit)
    .select({
      intentId: 'ci.id',
      bookingId: 'ci.booking_id',
      paymentId: 'ci.payment_id',
      refundIdempotencyKey: 'ci.refund_idempotency_key',
      intentStatus: 'ci.status',
      refundId: 'ci.refund_id',
      refundedAt: 'ci.refunded_at',
      createdAt: 'ci.created_at',
      completedAt: 'ci.completed_at',
      notificationIdempotencyKey: 'ci.notification_idempotency_key',
      notificationStatus: 'ci.notification_status',
      notificationAttempts: 'ci.notification_attempts',
      notificationSentAt: 'ci.notification_sent_at',
      userId: 'b.user_id',
      guestEmail: 'b.guest_email',
      userEmail: 'u.email',
      referenceCode: 'b.reference_code',
      bookingStatus: 'b.status',
      totalAmountVnd: 'b.total_amount_vnd',
      movieTitle: 'm.title',
    });

  const results = [];
  for (const row of intents) {
    try {
      if (!await claimRecovery(database, row.intentId, 'refund')) continue;
      const started = {
        booking: {
          id: row.bookingId,
          user_id: row.userId,
          guest_email: row.guestEmail,
          user_email: row.userEmail,
          reference_code: row.referenceCode,
          status: row.bookingStatus,
          total_amount_vnd: row.totalAmountVnd,
          movie_title: row.movieTitle,
        },
        intent: {
          id: row.intentId,
          booking_id: row.bookingId,
          payment_id: row.paymentId,
          refund_idempotency_key: row.refundIdempotencyKey,
          status: row.intentStatus,
          refund_id: row.refundId,
          refunded_at: row.refundedAt,
          created_at: row.createdAt,
          completed_at: row.completedAt,
          notification_idempotency_key: row.notificationIdempotencyKey,
          notification_status: row.notificationStatus,
          notification_attempts: row.notificationAttempts,
          notification_sent_at: row.notificationSentAt,
        },
      };
      results.push(await continueCancellation(database, refundClient, started));
    } catch (error) {
      logger.error({ event: 'cancellation_refund_recovery_failed', intentId: row.intentId, ...safeErrorMetadata(error) });
    }
  }
  return results;
}

export async function deliverCancellationNotification(database, notifier, notification) {
  const { bookingId, intentId } = notification;
  const claimed = await database('booking_cancellation_intents')
    .where({ id: intentId, booking_id: bookingId, status: 'completed', notification_status: 'pending' })
    .whereNotNull('notification_idempotency_key')
    .update({
      notification_status: 'processing',
      notification_attempts: database.raw('?? + 1', ['notification_attempts']),
    });
  if (claimed !== 1) return false;

  try {
    await notifier.sendCancellation(notification);
  } catch (error) {
    await database('booking_cancellation_intents')
      .where({ id: intentId, booking_id: bookingId, notification_status: 'processing' })
      .update({ notification_status: 'unknown' });
    throw error;
  }
  const marked = await database('booking_cancellation_intents')
    .where({ id: intentId, booking_id: bookingId, notification_status: 'processing' })
    .update({ notification_status: 'sent', notification_sent_at: database.fn.now() });
  if (marked !== 1) throw new Error('Cancellation notification state changed after delivery');
  return true;
}

export async function reconcileCancellationNotifications(
  database,
  notifier,
  { limit = 20, bookingIds = null } = {},
) {
  if (!notifier?.configured || typeof notifier.sendCancellation !== 'function') {
    return [];
  }
  const query = database('booking_cancellation_intents as ci')
    .join('bookings as b', 'b.id', 'ci.booking_id')
    .join('showtimes as sh', 'sh.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .where({
      'ci.status': CANCELLATION_INTENT_STATUS.COMPLETED,
      'ci.notification_status': 'pending',
    })
    .where((builder) => builder.whereNull('ci.notification_reconcile_after')
      .orWhere('ci.notification_reconcile_after', '<=', database.fn.now()))
    .whereNotNull('ci.notification_idempotency_key');
  if (bookingIds) query.whereIn('ci.booking_id', bookingIds);
  const rows = await query
    .orderByRaw('COALESCE(??, ??) ASC', ['ci.notification_reconcile_after', 'ci.completed_at'])
    .orderBy('ci.id', 'asc')
    .limit(limit)
    .select({
      intentId: 'ci.id',
      bookingId: 'ci.booking_id',
      email: database.raw('COALESCE(??, ??)', ['u.email', 'b.guest_email']),
      referenceCode: 'b.reference_code',
      movieTitle: 'm.title',
      refundAmountVnd: 'b.total_amount_vnd',
      cancelledAt: 'ci.completed_at',
      idempotencyKey: 'ci.notification_idempotency_key',
    });

  const delivered = [];
  for (const row of rows) {
    try {
      if (!await claimRecovery(database, row.intentId, 'notification')) continue;
      const sent = await deliverCancellationNotification(database, notifier, {
        ...row,
        refundAmountVnd: Number(row.refundAmountVnd),
      });
      if (sent) delivered.push(row.intentId);
    } catch (error) {
      logger.error({ event: 'cancellation_notification_recovery_failed', intentId: row.intentId, ...safeErrorMetadata(error) });
    }
  }
  return delivered;
}
