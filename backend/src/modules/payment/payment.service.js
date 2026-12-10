import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { paymentLogger as logger, safeErrorMetadata } from '../../config/security-logger.js';

const PAYMENT_COLUMNS = [
  'id',
  'booking_id',
  'amount_vnd',
  'status',
  'provider_reference',
  'paid_at',
  'refunded_at',
  'payment_method',
];

const CORE_REJECTIONS_REQUIRING_SIMULATED_REFUND = new Set([
  'BOOKING_HOLD_EXPIRED',
  'SEAT_HOLD_LOST',
  'BOOKING_SEAT_SHOWTIME_MISMATCH',
]);
const UNKNOWN_OUTCOME_BACKOFF_THRESHOLD = 20;
const UNKNOWN_OUTCOME_RETRY_MS = 60_000;

export class PaymentServiceError extends Error {
  constructor(code, message, status = 409, details = null) {
    super(message);
    this.name = 'PaymentServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function requiresSimulatedRefund(error) {
  if (CORE_REJECTIONS_REQUIRING_SIMULATED_REFUND.has(error?.code)) {
    return true;
  }
  return error?.code === 'BOOKING_NOT_PENDING'
    && ['cancelled', 'expired'].includes(error?.details?.bookingStatus);
}

function assertUuid(value, code) {
  if (!z.uuid().safeParse(value).success) {
    throw new PaymentServiceError(code, 'Invalid identifier', 400);
  }
}

async function lockPaymentMutation(trx, paymentId) {
  await trx.raw(
    'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
    [`refund:${paymentId.toLowerCase()}`],
  );
}

function toIso(value) {
  return value ? new Date(value).toISOString() : null;
}

function toPaymentResult(payment, confirmation = null) {
  return {
    paymentId: payment.id,
    bookingId: payment.booking_id,
    amountVnd: Number(payment.amount_vnd),
    status: payment.status,
    providerReference: payment.provider_reference,
    paidAt: toIso(payment.paid_at),
    refundedAt: toIso(payment.refunded_at),
    confirmationStatus: confirmation?.status || (
      payment.status === 'refunded' ? 'refunded' : 'not_required'
    ),
  };
}

function assertIdempotentReplay(payment, {
  bookingId,
  amountVnd,
  paymentMethod,
  simulateOutcome,
}) {
  const outcomeMatches = payment.status === simulateOutcome
    || (payment.status === 'refunded' && simulateOutcome === 'succeeded');
  if (
    payment.booking_id !== bookingId
    || Number(payment.amount_vnd) !== amountVnd
    || payment.payment_method !== paymentMethod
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
    .first(PAYMENT_COLUMNS);
}

function toConfirmationPayload(payment) {
  return {
    bookingId: payment.booking_id,
    paymentId: payment.id,
    eventId: payment.event_id || payment.id,
    providerReference: payment.provider_reference,
    status: payment.status,
    amountVnd: Number(payment.amount_vnd),
    paidAt: toIso(payment.paid_at),
  };
}

async function confirmWithCore(
  coreClient,
  payload,
  eventId,
  outboundHeaders,
) {
  if (!coreClient || typeof coreClient.confirmPayment !== 'function') {
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_UNAVAILABLE',
      'Core Service confirmation is not configured',
      503,
    );
  }
  try {
    const confirmation = await coreClient.confirmPayment(payload, {
      eventId,
      outboundHeaders,
    });
    const expectedStatus = payload.status === 'succeeded' ? 'confirmed' : 'cancelled';
    if (
      confirmation?.bookingId !== payload.bookingId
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

async function markSimulatedRefund(database, payment, reason, leaseToken) {
  return database.transaction(async (trx) => {
    await lockPaymentMutation(trx, payment.id);
    const ownedLease = await trx('payment_confirmation_outbox')
      .where({ payment_id: payment.id, status: 'processing', lease_token: leaseToken })
      .forUpdate()
      .first('payment_id');
    if (!ownedLease) return false;

    const refundKey = `refund:${payment.id}`;
    await trx('payment_refunds').insert({
      payment_id: payment.id,
      refund_idempotency_key: refundKey,
      status: 'succeeded',
      refund_reference: `SIM_REFUND_${payment.id}`,
      refunded_at: trx.fn.now(),
    }).onConflict('payment_id').ignore();
    await trx('payments')
      .where({ id: payment.id, status: 'succeeded' })
      .update({ status: 'refunded', refunded_at: trx.fn.now() });
    await trx('payment_confirmation_outbox')
      .where({ payment_id: payment.id, status: 'processing', lease_token: leaseToken })
      .update({
        status: 'refunded',
        lease_token: null,
        last_error: reason,
        completed_at: trx.fn.now(),
      });
    return true;
  });
}

export async function reconcilePaymentConfirmation(
  database,
  coreClient,
  paymentId,
  { outboundHeaders } = {},
) {
  const lease = await database.transaction(async (trx) => {
    await lockPaymentMutation(trx, paymentId);
    const now = await trx.select(trx.raw('clock_timestamp() as now')).first();
    const outbox = await trx('payment_confirmation_outbox')
      .where({ payment_id: paymentId })
      .whereIn('status', ['pending', 'processing'])
      .where('next_attempt_at', '<=', now.now)
      .forUpdate()
      .first();
    if (!outbox) return null;

    const payment = await trx('payments')
      .where({ id: paymentId })
      .first(PAYMENT_COLUMNS);
    if (!payment) return null;

    const leaseToken = randomUUID();
    await trx('payment_confirmation_outbox')
      .where({ payment_id: paymentId })
      .update({
        status: 'processing',
        lease_token: leaseToken,
        attempts: outbox.attempts + 1,
        next_attempt_at: trx.raw("clock_timestamp() + interval '30 seconds'"),
      });
    return {
      payment,
      payload: outbox.payload || toConfirmationPayload(payment),
      eventId: outbox.event_id,
      leaseToken,
      attempts: outbox.attempts + 1,
    };
  });

  if (!lease) {
    const confirmation = await database('payment_confirmation_outbox')
      .where({ payment_id: paymentId })
      .first(['status']);
    const payment = await database('payments').where({ id: paymentId }).first();
    return { data: toPaymentResult(payment, confirmation) };
  }

  try {
    await confirmWithCore(
      coreClient,
      lease.payload,
      lease.eventId,
      outboundHeaders,
    );
    await database.transaction(async (trx) => {
      await lockPaymentMutation(trx, paymentId);
      await trx('payment_confirmation_outbox')
        .where({
          payment_id: paymentId,
          status: 'processing',
          lease_token: lease.leaseToken,
        })
        .update({
          status: 'completed',
          lease_token: null,
          last_error: null,
          completed_at: trx.fn.now(),
          next_attempt_at: trx.fn.now(),
        });
    });
  } catch (error) {
    if (
      lease.payment.status === 'succeeded'
      && requiresSimulatedRefund(error)
    ) {
      const refunded = await markSimulatedRefund(
        database,
        lease.payment,
        error.code,
        lease.leaseToken,
      );
      if (refunded) throw error;
    } else {
      const delayMs = lease.attempts >= UNKNOWN_OUTCOME_BACKOFF_THRESHOLD
        ? UNKNOWN_OUTCOME_RETRY_MS
        : 5000;
      await database.transaction(async (trx) => {
        await lockPaymentMutation(trx, paymentId);
        await trx('payment_confirmation_outbox')
          .where({
            payment_id: paymentId,
            status: 'processing',
            lease_token: lease.leaseToken,
          })
          .update({
            status: 'pending',
            lease_token: null,
            last_error: error.code || 'CORE_CONFIRMATION_UNAVAILABLE',
            next_attempt_at: trx.raw(
              `clock_timestamp() + interval '${delayMs} milliseconds'`,
            ),
          });
      });
      throw error;
    }
  }

  const [payment, confirmation] = await Promise.all([
    database('payments').where({ id: paymentId }).first(),
    database('payment_confirmation_outbox').where({ payment_id: paymentId }).first(),
  ]);
  return { data: toPaymentResult(payment, confirmation) };
}

export async function reconcilePendingPaymentConfirmations(database, coreClient, {
  limit = 25,
} = {}) {
  const rows = await database('payment_confirmation_outbox')
    .whereIn('status', ['pending', 'processing'])
    .where('next_attempt_at', '<=', database.raw('clock_timestamp()'))
    .orderBy('next_attempt_at', 'asc')
    .limit(limit)
    .select(['payment_id']);
  for (const row of rows) {
    try {
      await reconcilePaymentConfirmation(database, coreClient, row.payment_id);
    } catch (error) {
      logger.warn(
        {
          event: 'payment_reconciliation_retry',
          ...safeErrorMetadata(error),
        },
        'payment reconciliation retry',
      );
    }
  }
}

export async function processSimulatedPayment(
  database,
  {
    bookingId,
    idempotencyKey,
    paymentMethod,
    simulateOutcome,
    actor,
    coreClient,
    outboundHeaders,
  },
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

  if (!coreClient || typeof coreClient.checkBookingPaymentAccess !== 'function') {
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_UNAVAILABLE',
      'Core Service booking validation is not configured',
      503,
    );
  }
  const existingByKey = await database('payments')
    .where({ idempotency_key: idempotencyKey })
    .first(['id']);
  let booking;
  try {
    booking = await coreClient.checkBookingPaymentAccess(
      {
        bookingId,
        operation: existingByKey ? 'access' : 'process',
        ...(existingByKey ? {} : { simulateOutcome }),
        actor,
      },
      { outboundHeaders },
    );
  } catch (error) {
    if (
      !existingByKey
      && requiresSimulatedRefund(error)
    ) {
      const racedPayment = await database('payments')
        .where({ idempotency_key: idempotencyKey })
        .first(['id']);
      if (racedPayment) {
        booking = await coreClient.checkBookingPaymentAccess(
          {
            bookingId,
            operation: 'access',
            actor,
          },
          { outboundHeaders },
        );
      } else {
        throw error;
      }
    }
    if (booking) {
      // A concurrent request completed the same Payment before Core eligibility
      // finished; continue through Payment-owned idempotency reconciliation.
    } else {
      if (error instanceof PaymentServiceError) throw error;
      if (error?.code && Number.isInteger(error.status)) {
        throw new PaymentServiceError(error.code, error.message, error.status);
      }
      throw new PaymentServiceError(
        'CORE_CONFIRMATION_UNAVAILABLE',
        'Core Service could not validate the booking',
        503,
      );
    }
  }
  const amountVnd = Number(booking.amountVnd);
  if (
    booking.bookingId !== bookingId
    || !Number.isSafeInteger(amountVnd)
    || amountVnd < 0
  ) {
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_INVALID',
      'Core Service returned an invalid booking',
      502,
    );
  }

  const { payment, shouldConfirm } = await database.transaction(async (trx) => {
    await trx.raw(
      'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      [`payment-booking:${bookingId}`],
    );
    const existing = await findByIdempotencyKey(trx, idempotencyKey);
    if (existing) {
      assertIdempotentReplay(existing, {
        bookingId,
        amountVnd,
        paymentMethod,
        simulateOutcome,
      });
      return { payment: existing, shouldConfirm: !['refunded'].includes(existing.status) };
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

    const providerReference = `SIM_PAY_${randomUUID()}`;
    const [inserted] = await trx('payments')
      .insert({
        booking_id: bookingId,
        amount_vnd: amountVnd,
        status: 'pending',
        idempotency_key: idempotencyKey,
        payment_method: paymentMethod,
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
      assertIdempotentReplay(conflictingPayment, {
        bookingId,
        amountVnd,
        paymentMethod,
        simulateOutcome,
      });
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
      .first(PAYMENT_COLUMNS);

    await trx('payment_confirmation_outbox').insert({
      payment_id: payment.id,
      event_id: payment.id,
      payload: toConfirmationPayload(payment),
    });

    return { payment, shouldConfirm: true };
  });

  if (shouldConfirm) {
    await reconcilePaymentConfirmation(database, coreClient, payment.id, {
      outboundHeaders,
    });
  }
  const [currentPayment, confirmation] = await Promise.all([
    database('payments').where({ id: payment.id }).first(),
    database('payment_confirmation_outbox').where({ payment_id: payment.id }).first(),
  ]);
  return { data: toPaymentResult(currentPayment, confirmation) };
}

export async function getPaymentResult(
  database,
  coreClient,
  { bookingId, userId, authVersion, outboundHeaders },
) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  if (!coreClient || typeof coreClient.checkBookingPaymentAccess !== 'function') {
    throw new PaymentServiceError(
      'CORE_CONFIRMATION_UNAVAILABLE',
      'Core Service booking validation is not configured',
      503,
    );
  }
  await coreClient.checkBookingPaymentAccess(
    {
      bookingId,
      operation: 'access',
      actor: { type: 'customer', userId, authVersion },
    },
    { outboundHeaders },
  );

  const payment = await database('payments')
    .where({ booking_id: bookingId })
    .orderBy('created_at', 'desc')
    .first(PAYMENT_COLUMNS);
  if (!payment) {
    throw new PaymentServiceError('PAYMENT_NOT_FOUND', 'Payment does not exist', 404);
  }
  const confirmation = await database('payment_confirmation_outbox')
    .where({ payment_id: payment.id })
    .first(['status']);
  return { data: toPaymentResult(payment, confirmation) };
}

export async function processInternalRefund(database, {
  idempotencyKey,
  paymentId,
  bookingId,
  amountVnd,
}) {
  assertUuid(paymentId, 'INVALID_PAYMENT_ID');
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  paymentId = paymentId.toLowerCase();
  bookingId = bookingId.toLowerCase();
  if (typeof idempotencyKey === 'string') {
    idempotencyKey = idempotencyKey.toLowerCase();
  }
  if (
    typeof idempotencyKey !== 'string'
    || idempotencyKey !== `refund:${paymentId}`
    || !Number.isSafeInteger(amountVnd)
    || amountVnd < 0
  ) {
    throw new PaymentServiceError('VALIDATION_ERROR', 'Refund request is invalid', 400);
  }

  const result = await database.transaction(async (trx) => {
    await lockPaymentMutation(trx, paymentId);
    const reservation = await trx('payment_cancellation_reservations')
      .where({ payment_id: paymentId })
      .first('id');
    if (reservation) {
      throw new PaymentServiceError(
        'CANCELLATION_RESERVATION_REQUIRED',
        'The payment is reserved for a fenced cancellation',
        409,
      );
    }
    const existing = await trx('payment_refunds')
      .where({ refund_idempotency_key: idempotencyKey })
      .forUpdate()
      .first([
        'id',
        'payment_id',
        'status',
        'refund_reference',
        'refunded_at',
      ]);
    if (existing) {
      const payment = await trx('payments')
        .where({ id: existing.payment_id })
        .first(['id', 'booking_id', 'amount_vnd', 'status', 'refunded_at']);
      if (
        !payment
        || payment.id !== paymentId
        || payment.booking_id !== bookingId
        || Number(payment.amount_vnd) !== amountVnd
      ) {
        throw new PaymentServiceError(
          'IDEMPOTENCY_CONFLICT',
          'Refund key was already used with a different request',
        );
      }
      if (existing.status === 'failed') {
        throw new PaymentServiceError(
          'REFUND_FAILED',
          'Refund was definitively rejected',
          422,
        );
      }
      return {
        refund: existing,
        payment,
      };
    }

    const payment = await trx('payments')
      .where({ id: paymentId })
      .forUpdate()
      .first(['id', 'booking_id', 'amount_vnd', 'status', 'refunded_at']);
    if (!payment) {
      throw new PaymentServiceError('PAYMENT_NOT_FOUND', 'Payment does not exist', 404);
    }
    if (
      payment.booking_id !== bookingId
      || Number(payment.amount_vnd) !== amountVnd
    ) {
      throw new PaymentServiceError(
        'PAYMENT_BOOKING_MISMATCH',
        'Payment does not match the refund request',
        404,
      );
    }
    if (!['succeeded', 'refunded'].includes(payment.status)) {
      throw new PaymentServiceError(
        'PAYMENT_NOT_REFUNDABLE',
        'Payment cannot be refunded in its current state',
        409,
      );
    }

    const refundAt = payment.refunded_at || trx.fn.now();
    const [refund] = await trx('payment_refunds')
      .insert({
        payment_id: payment.id,
        refund_idempotency_key: idempotencyKey,
        status: 'succeeded',
        refund_reference: `SIM_REFUND_${payment.id}`,
        refunded_at: refundAt,
      })
      .returning([
        'id',
        'payment_id',
        'status',
        'refund_reference',
        'refunded_at',
      ]);
    await trx('payments')
      .where({ id: payment.id })
      .update({ status: 'refunded', refunded_at: refundAt });
    return {
      refund,
      payment: { ...payment, status: 'refunded', refunded_at: refundAt },
    };
  });

  return {
    refundId: result.refund.id,
    paymentId: result.payment.id,
    status: result.refund.status === 'succeeded' ? 'refunded' : 'pending',
    ...(result.refund.refunded_at
      ? { refundedAt: toIso(result.refund.refunded_at) }
      : {}),
  };
}

export async function reserveCancellationPayment(database, { bookingId, intentId }) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  assertUuid(intentId, 'INVALID_INTENT_ID');
  bookingId = bookingId.toLowerCase();
  intentId = intentId.toLowerCase();

  return database.transaction(async (trx) => {
    await trx.raw(
      'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      [`cancellation-intent:${intentId}`],
    );
    await trx.raw(
      'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      [`payment-booking:${bookingId}`],
    );
    const existing = await trx('payment_cancellation_reservations')
      .where((query) => query.where({ booking_id: bookingId })
        .orWhere({ intent_id: intentId }))
      .first();
    if (existing) {
      if (existing.booking_id !== bookingId || existing.intent_id !== intentId) {
        throw new PaymentServiceError('CANCELLATION_BINDING_CONFLICT', 'Cancellation binding conflicts with an existing reservation');
      }
      await lockPaymentMutation(trx, existing.payment_id);
      const current = await trx('payment_cancellation_reservations').where({ id: existing.id }).first();
      if (!current) throw new PaymentServiceError('CANCELLATION_BINDING_CONFLICT', 'Cancellation reservation is unavailable');
      if (current.status === 'failed') return { status: 'pending', bookingId, intentId };
      return {
        status: 'reserved',
        bookingId,
        intentId,
        paymentId: current.payment_id,
        amountVnd: current.amount_vnd,
        reservationVersion: current.version,
      };
    }

    const paymentIds = await trx('payments').where({ booking_id: bookingId }).orderBy('id').pluck('id');
    for (const id of paymentIds) await lockPaymentMutation(trx, id);
    const payments = await trx('payments').where({ booking_id: bookingId }).select(['id', 'status']);
    const succeeded = payments.filter((payment) => payment.status === 'succeeded');
    if (succeeded.length !== 1 || payments.some((payment) => !['succeeded', 'failed'].includes(payment.status))) {
      return { status: 'pending', bookingId, intentId };
    }
    const failedIds = payments.filter((payment) => payment.status === 'failed').map((payment) => payment.id);
    if (failedIds.length && await trx('payment_confirmation_outbox')
      .whereIn('payment_id', failedIds).whereNot('status', 'completed').first('payment_id')) {
      return { status: 'pending', bookingId, intentId };
    }
    const paymentId = succeeded[0].id;
    if (await trx('payment_cancellation_reservations').where({ payment_id: paymentId }).first('id')) {
      throw new PaymentServiceError('CANCELLATION_BINDING_CONFLICT', 'Payment is already reserved');
    }
    const payment = await trx('payments').where({ id: paymentId, booking_id: bookingId })
      .forUpdate().first(['status', 'amount_vnd']);
    const confirmation = await trx('payment_confirmation_outbox')
      .where({ payment_id: paymentId }).first(['status']);
    const priorRefund = await trx('payment_refunds').where({ payment_id: paymentId }).first('id');
    if (payment?.status !== 'succeeded' || confirmation?.status !== 'completed' || priorRefund) {
      return { status: 'pending', bookingId, intentId };
    }

    const [reservation] = await trx('payment_cancellation_reservations').insert({
      booking_id: bookingId,
      intent_id: intentId,
      payment_id: paymentId,
      amount_vnd: payment.amount_vnd,
    }).returning(['version', 'amount_vnd']);
    return {
      status: 'reserved',
      bookingId,
      intentId,
      paymentId,
      amountVnd: reservation.amount_vnd,
      reservationVersion: reservation.version,
    };
  });
}

export async function refundCancellationPayment(database, {
  bookingId, intentId, paymentId, amountVnd, reservationVersion, idempotencyKey,
}) {
  assertUuid(bookingId, 'INVALID_BOOKING_ID');
  assertUuid(intentId, 'INVALID_INTENT_ID');
  assertUuid(paymentId, 'INVALID_PAYMENT_ID');
  assertUuid(reservationVersion, 'INVALID_RESERVATION_VERSION');
  bookingId = bookingId.toLowerCase();
  intentId = intentId.toLowerCase();
  paymentId = paymentId.toLowerCase();
  reservationVersion = reservationVersion.toLowerCase();
  if (!Number.isSafeInteger(amountVnd) || amountVnd < 0 || idempotencyKey !== `refund:${paymentId}`) {
    throw new PaymentServiceError('VALIDATION_ERROR', 'Refund request is invalid', 400);
  }

  return database.transaction(async (trx) => {
    await lockPaymentMutation(trx, paymentId);
    const reservation = await trx('payment_cancellation_reservations')
      .where({ payment_id: paymentId }).forUpdate().first();
    if (!reservation || reservation.booking_id !== bookingId || reservation.intent_id !== intentId
      || reservation.version !== reservationVersion || reservation.amount_vnd !== amountVnd) {
      throw new PaymentServiceError('CANCELLATION_BINDING_CONFLICT', 'Cancellation reservation does not match');
    }
    if (reservation.status === 'refunded') {
      return {
        status: 'refunded', bookingId, intentId, paymentId, amountVnd, reservationVersion,
        refundId: reservation.refund_id, refundedAt: toIso(reservation.refunded_at),
      };
    }
    if (reservation.status !== 'reserved') {
      return { status: 'pending', bookingId, intentId, paymentId, reservationVersion };
    }
    const payment = await trx('payments').where({ id: paymentId, booking_id: bookingId })
      .forUpdate().first(['status', 'amount_vnd']);
    const confirmation = await trx('payment_confirmation_outbox')
      .where({ payment_id: paymentId }).first('status');
    if (payment?.status !== 'succeeded' || payment.amount_vnd !== amountVnd || confirmation?.status !== 'completed') {
      return { status: 'pending', bookingId, intentId, paymentId, reservationVersion };
    }
    const priorRefund = await trx('payment_refunds').where({ payment_id: paymentId }).first('id');
    if (priorRefund) return { status: 'pending', bookingId, intentId, paymentId, reservationVersion };

    const [refund] = await trx('payment_refunds').insert({
      payment_id: paymentId,
      refund_idempotency_key: idempotencyKey,
      status: 'succeeded',
      refund_reference: `SIM_REFUND_${paymentId}`,
      refunded_at: trx.fn.now(),
    }).returning(['id', 'refunded_at']);
    await trx('payments').where({ id: paymentId }).update({ status: 'refunded', refunded_at: refund.refunded_at });
    await trx('payment_cancellation_reservations').where({ id: reservation.id }).update({
      status: 'refunded',
      refund_id: refund.id,
      refunded_at: refund.refunded_at,
    });
    return {
      status: 'refunded', bookingId, intentId, paymentId, amountVnd, reservationVersion,
      refundId: refund.id, refundedAt: toIso(refund.refunded_at),
    };
  });
}
