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
    notificationDue: intent.notification_status !== 'sent' && Boolean(intent.notification_idempotency_key),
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

    if (actor.type === 'guest') {
      let verified;
      try {
        verified = await verifyCancellationChallenge(trx, {
          lookupId: guestAccess.lookupId,
          code: guestAccess.code,
          bookingId: booking.id,
          guestEmail: booking.guest_email,
          secret: ticketLookupSecret,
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

    const existing = await loadIntent(trx, booking.id);
    if (existing?.status === CANCELLATION_INTENT_STATUS.COMPLETED) {
      if (!existing.refunded_at) {
        cancellationError(503, 'CANCELLATION_UNAVAILABLE', 'Trạng thái hủy không nhất quán.');
      }
      return {
        completed: true,
        completedNow: false,
        booking,
        intent: existing,
      };
    }
    if (existing?.status === CANCELLATION_INTENT_STATUS.FAILED) {
      return { failed: true, booking, intent: existing };
    }
    if (existing) {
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
      const consumed = await trx('ticket_lookup_challenges')
        .where({
          id: guestAccess.lookupId,
          booking_id: booking.id,
          used_at: null,
        })
        .update({ used_at: trx.fn.now() });
      if (consumed !== 1) {
        cancellationError(400, 'INVALID_OR_EXPIRED_CODE', 'Mã xác minh không đúng hoặc đã hết hạn.');
      }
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

export async function processBookingCancellation(database, refundClient, options) {
  const started = await createCancellationIntentForBooking(database, options);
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
    notificationDue: completed.intent.notification_status !== 'sent',
  };
}

export async function markCancellationNotificationSent(database, {
  bookingId,
  intentId,
}) {
  await database.transaction(async (trx) => {
    const intent = await trx('booking_cancellation_intents')
      .where({ id: intentId, booking_id: bookingId, status: 'completed' })
      .forUpdate()
      .first(['id', 'notification_status']);
    if (!intent || intent.notification_status === 'sent') return;
    await trx('booking_cancellation_intents')
      .where({ id: intent.id, notification_status: 'pending' })
      .update({
        notification_status: 'sent',
        notification_sent_at: trx.fn.now(),
      });
  });
}

export async function recordCancellationNotificationAttempt(database, {
  bookingId,
  intentId,
}) {
  await database('booking_cancellation_intents')
    .where({ id: intentId, booking_id: bookingId, status: 'completed' })
    .whereNotNull('notification_idempotency_key')
    .increment('notification_attempts', 1);
}
