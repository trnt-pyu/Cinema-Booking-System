import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const CORE_REJECTIONS_REQUIRING_SIMULATED_REFUND = new Set([
  'BOOKING_HOLD_EXPIRED',
  'SEAT_HOLD_LOST',
  'BOOKING_NOT_PENDING',
  'BOOKING_SEAT_SHOWTIME_MISMATCH',
]);

export class PaymentServiceError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'PaymentServiceError';
    this.code = code;
    this.status = status;
  }
}

function assertUuid(value, code) {
  if (!z.uuid().safeParse(value).success) {
    throw new PaymentServiceError(code, 'Invalid identifier', 400);
  }
}

function toIso(value) {
  return value ? new Date(value).toISOString() : null;
}

function toPaymentResult(payment) {
  return {
    paymentId: payment.id,
    bookingId: payment.booking_id,
    amountVnd: Number(payment.amount_vnd),
    status: payment.status,
    providerReference: payment.provider_reference,
    paidAt: toIso(payment.paid_at),
    refundedAt: toIso(payment.refunded_at),
  };
}

function assertActorOwnsBooking(booking, actor) {
  if (actor?.type === 'customer' && booking.user_id === actor.userId) return;
  if (
    actor?.type === 'guest'
    && booking.user_id === null
    && booking.id === actor.bookingId
  ) return;
  throw new PaymentServiceError('BOOKING_FORBIDDEN', 'You cannot access this booking', 403);
}

function assertIdempotentReplay(payment, { bookingId, amountVnd, simulateOutcome }) {
  const outcomeMatches = payment.status === simulateOutcome
    || (payment.status === 'refunded' && simulateOutcome === 'succeeded');
  if (
    payment.booking_id !== bookingId
    || Number(payment.amount_vnd) !== amountVnd
    || !outcomeMatches
  ) {
    throw new PaymentServiceError(
      'IDEMPOTENCY_CONFLICT',
      'Idempotency-Key was already used with a different request',
    );
  }
  if (payment.status === 'pending') {
    throw new PaymentServiceError('PAYMENT_IN_PROGRESS', 'Payment is still being processed');
  }
  return toPaymentResult(payment);
}

async function findByIdempotencyKey(trx, idempotencyKey) {
  return trx('payments')
    .where({ idempotency_key: idempotencyKey })
    .forUpdate()
    .first([
      'id',
      'booking_id',
      'amount_vnd',
      'status',
      'provider_reference',
      'paid_at',
      'refunded_at',
    ]);
}

async function assertActiveSeatHolds(trx, bookingId) {
  const bookingSeats = await trx('booking_seats')
    .where({ booking_id: bookingId })
    .orderBy('showtime_seat_id', 'asc')
    .select('showtime_seat_id');
  if (!bookingSeats.length) {
    throw new PaymentServiceError('BOOKING_SEATS_EMPTY', 'Booking has no seats');
  }

  const showtimeSeats = await trx('showtime_seats')
    .whereIn('id', bookingSeats.map((seat) => seat.showtime_seat_id))
    .orderBy('id', 'asc')
    .forUpdate()
    .select(['id', 'status', 'held_by_booking_id', 'hold_expires_at']);
  if (
    showtimeSeats.length !== bookingSeats.length
    || showtimeSeats.some((seat) => (
      seat.status !== 'held' || seat.held_by_booking_id !== bookingId
    ))
  ) {
    throw new PaymentServiceError('SEAT_HOLD_LOST', 'One or more booking seats are no longer held');
  }

  const databaseTime = await trx.raw('SELECT clock_timestamp() AS now');
  const now = new Date(databaseTime.rows[0].now).getTime();
  if (showtimeSeats.some((seat) => (
    !seat.hold_expires_at || new Date(seat.hold_expires_at).getTime() <= now
  ))) {
    throw new PaymentServiceError('BOOKING_HOLD_EXPIRED', 'The booking seat hold has expired');
  }
}

function toConfirmationPayload(payment) {
  return {
    bookingId: payment.booking_id,
    paymentId: payment.id,
    providerReference: payment.provider_reference,
    status: payment.status,
    amountVnd: Number(payment.amount_vnd),
    paidAt: toIso(payment.paid_at),
  };
}

async function confirmWithCore(coreClient, payment) {
  if (!coreClient || typeof coreClient.confirmPayment !== 'function') {
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_UNAVAILABLE',
      'Core Service confirmation is not configured',
      503,
    );
  }
  try {
    const confirmation = await coreClient.confirmPayment(toConfirmationPayload(payment));
    const expectedStatus = payment.status === 'succeeded' ? 'confirmed' : 'cancelled';
    if (
      confirmation?.bookingId !== payment.booking_id
      || confirmation?.status !== expectedStatus
    ) {
      throw new PaymentServiceError(
        'CORE_CONFIRMATION_INVALID',
        'Core Service returned an inconsistent confirmation',
        502,
      );
    }
  } catch (error) {
    if (error instanceof PaymentServiceError) throw error;
    if (error?.code && Number.isInteger(error.status)) {
      throw new PaymentServiceError(error.code, error.message, error.status);
    }
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_UNAVAILABLE',
      'Core Service could not confirm the payment',
      503,
    );
  }
}

export async function processSimulatedPayment(
  database,
  { bookingId, idempotencyKey, paymentMethod, simulateOutcome, actor, coreClient },
) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  bookingId = bookingId.toLowerCase();
  assertUuid(idempotencyKey, 'INVALID_IDEMPOTENCY_KEY');
  idempotencyKey = idempotencyKey.toLowerCase();
  if (paymentMethod !== 'simulator_card') {
    throw new PaymentServiceError('PAYMENT_METHOD_UNSUPPORTED', 'Unsupported payment method', 400);
  }
  if (!['succeeded', 'failed'].includes(simulateOutcome)) {
    throw new PaymentServiceError('INVALID_PAYMENT_OUTCOME', 'Invalid simulator outcome', 400);
  }

  const { payment, shouldConfirm } = await database.transaction(async (trx) => {
    const booking = await trx('bookings')
      .where({ id: bookingId })
      .forUpdate()
      .first(['id', 'user_id', 'status', 'total_amount_vnd']);
    if (!booking) {
      throw new PaymentServiceError('BOOKING_NOT_FOUND', 'Booking does not exist', 404);
    }
    assertActorOwnsBooking(booking, actor);

    const amountVnd = Number(booking.total_amount_vnd);
    if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0) {
      throw new PaymentServiceError('BOOKING_AMOUNT_INVALID', 'Booking total is invalid', 422);
    }

    const existing = await findByIdempotencyKey(trx, idempotencyKey);
    if (existing) {
      assertIdempotentReplay(existing, { bookingId, amountVnd, simulateOutcome });
      return { payment: existing, shouldConfirm: existing.status !== 'refunded' };
    }
    if (booking.status !== 'pending') {
      throw new PaymentServiceError(
        'BOOKING_NOT_PENDING',
        'Only a pending booking can be paid',
      );
    }

    const priorPayment = await trx('payments')
      .where({ booking_id: bookingId })
      .orderBy('created_at', 'desc')
      .forUpdate()
      .first(['id', 'status']);
    if (priorPayment) {
      throw new PaymentServiceError(
        priorPayment.status === 'pending' ? 'PAYMENT_IN_PROGRESS' : 'PAYMENT_ALREADY_PROCESSED',
        'This booking already has a payment attempt',
      );
    }

    if (simulateOutcome === 'succeeded') {
      await assertActiveSeatHolds(trx, bookingId);
    }

    const providerReference = `SIM_PAY_${randomUUID()}`;
    const [inserted] = await trx('payments')
      .insert({
        booking_id: bookingId,
        amount_vnd: amountVnd,
        status: 'pending',
        idempotency_key: idempotencyKey,
        provider_reference: providerReference,
      })
      .onConflict('idempotency_key')
      .ignore()
      .returning('id');

    if (!inserted) {
      const conflictingPayment = await findByIdempotencyKey(trx, idempotencyKey);
      if (!conflictingPayment) {
        throw new PaymentServiceError('PAYMENT_RETRY_REQUIRED', 'Payment state could not be reconciled', 503);
      }
      assertIdempotentReplay(conflictingPayment, { bookingId, amountVnd, simulateOutcome });
      return {
        payment: conflictingPayment,
        shouldConfirm: conflictingPayment.status !== 'refunded',
      };
    }

    await trx('payments')
      .where({ id: inserted.id, status: 'pending' })
      .update({
        status: simulateOutcome,
        paid_at: simulateOutcome === 'succeeded' ? trx.fn.now() : null,
      });
    const payment = await trx('payments')
      .where({ id: inserted.id })
      .first([
        'id',
        'booking_id',
        'amount_vnd',
        'status',
        'provider_reference',
        'paid_at',
        'refunded_at',
      ]);

    return { payment, shouldConfirm: true };
  });

  if (shouldConfirm) {
    try {
      await confirmWithCore(coreClient, payment);
    } catch (error) {
      if (
        payment.status === 'succeeded'
        && CORE_REJECTIONS_REQUIRING_SIMULATED_REFUND.has(error.code)
      ) {
        await database('payments')
          .where({ id: payment.id, status: 'succeeded' })
          .update({ status: 'refunded', refunded_at: database.fn.now() });
      }
      throw error;
    }
  }
  return { data: toPaymentResult(payment) };
}

export async function getPaymentResult(database, { bookingId, userId }) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  const booking = await database('bookings')
    .where({ id: bookingId })
    .first(['id', 'user_id']);
  if (!booking) {
    throw new PaymentServiceError('BOOKING_NOT_FOUND', 'Booking does not exist', 404);
  }
  if (booking.user_id !== userId) {
    throw new PaymentServiceError('BOOKING_FORBIDDEN', 'You cannot access this booking', 403);
  }

  const payment = await database('payments')
    .where({ booking_id: bookingId })
    .orderBy('created_at', 'desc')
    .first([
      'id',
      'booking_id',
      'amount_vnd',
      'status',
      'provider_reference',
      'paid_at',
      'refunded_at',
    ]);
  if (!payment) {
    throw new PaymentServiceError('PAYMENT_NOT_FOUND', 'Payment does not exist', 404);
  }
  return { data: toPaymentResult(payment) };
}
