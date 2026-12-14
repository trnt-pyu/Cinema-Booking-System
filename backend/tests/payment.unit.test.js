import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createPaymentApp } from '../src/payment-app.js';
import {
  PaymentServiceError,
  processSimulatedPayment,
  getPaymentResult,
  processInternalRefund,
  reconcilePaymentConfirmation,
  reconcilePendingPaymentConfirmations,
} from '../src/modules/payment/payment.service.js';
import {
  SERVICE_SCOPES,
  SERVICE_TOKEN_HEADER,
  createServiceIdentity,
} from '../src/security/service-token.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
import { signRequestCorrelation } from '../src/security/request-correlation.js';
import { bearer, TEST_JWT_SECRET } from './helpers/auth-token.js';

const TEST_INTERNAL_KEY = 'test-only-payment-internal-key-32-chars-minimum-1234';

function createPaymentTestDb(state) {
  const makeBuilder = (table) => {
    const ctx = { filters: [], patch: null, inserted: null };
    const b = {
      where(f) { ctx.filters.push(f); return b; },
      whereIn() { return b; },
      orderBy: () => b,
      limit: () => b,
      forUpdate: () => b,
      select: async () => (state.select ? state.select(table, ctx) : []),
      first: async () => state.first(table, ctx),
      insert(row) {
        ctx.inserted = row;
        const result = state.insert(table, row);
        const p = Promise.resolve(result);
        p.onConflict = () => ({
          ignore: () => {
            const p2 = Promise.resolve(result);
            p2.returning = async () => result;
            return p2;
          },
        });
        p.returning = async () => result;
        return p;
      },
      update: async (patch) => {
        ctx.patch = patch;
        return state.update ? state.update(table, ctx) : 1;
      },
    };
    return b;
  };
  const db = (table) => makeBuilder(table);
  db.fn = { now: () => new Date('2026-12-12T12:00:00Z') };
  db.raw = async (sql) => (state.raw ? state.raw(sql) : { rows: [{ '?column?': 1 }] });
  db.select = () => ({ first: async () => ({ now: new Date('2026-12-12T12:00:00Z') }) });
  db.transaction = async (cb) => cb(db);
  return db;
}

describe('payment.service pure unit tests', () => {
  it('processes simulated payment, persists outbox, and confirms with Core', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const outbox = { payment_id: paymentId, status: 'pending', event_id: paymentId, attempts: 0 };
    let storedPayment = null;

    const db = createPaymentTestDb({
      first: (table, ctx) => {
        if (table === 'payments') {
          if (ctx.filters.some((f) => f.idempotency_key)) return null;
          if (ctx.filters.some((f) => f.booking_id)) return null;
          return storedPayment;
        }
        if (table === 'payment_confirmation_outbox') return outbox;
        return null;
      },
      insert: (table, row) => {
        if (table === 'payments') {
          storedPayment = {
            id: paymentId,
            booking_id: row.booking_id,
            amount_vnd: row.amount_vnd,
            status: 'succeeded',
            provider_reference: row.provider_reference,
            paid_at: new Date('2026-12-12T12:00:00Z'),
            refunded_at: null,
            payment_method: row.payment_method,
          };
          return [{ id: paymentId }];
        }
        if (table === 'payment_confirmation_outbox') {
          Object.assign(outbox, row);
          return [outbox];
        }
        return [];
      },
      update: (table, ctx) => {
        if (table === 'payment_confirmation_outbox' && ctx.patch.status) {
          outbox.status = ctx.patch.status;
        }
        return 1;
      },
    });

    const coreClient = {
      checkBookingPaymentAccess: vi.fn().mockResolvedValue({ bookingId, amountVnd: 150000 }),
      confirmPayment: vi.fn().mockResolvedValue({ bookingId, status: 'confirmed' }),
    };

    const res = await processSimulatedPayment(db, {
      bookingId,
      paymentMethod: 'simulator_card',
      simulateOutcome: 'succeeded',
      idempotencyKey: randomUUID(),
      actor: { type: 'customer', userId: randomUUID(), authVersion: 0 },
      coreClient,
    });

    expect(res.data).toMatchObject({
      paymentId,
      bookingId,
      amountVnd: 150000,
      status: 'succeeded',
    });
    expect(coreClient.checkBookingPaymentAccess).toHaveBeenCalledTimes(1);
    expect(coreClient.confirmPayment).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate Idempotency-Key with mismatched payload (409 IDEMPOTENCY_CONFLICT) and prior booking payment (409)', async () => {
    const bookingId = randomUUID();
    const existingPayment = {
      id: randomUUID(),
      booking_id: bookingId,
      amount_vnd: 90000,
      status: 'succeeded',
      provider_reference: 'SIM_PAY_1',
      paid_at: new Date('2026-12-12T12:00:00Z'),
      refunded_at: null,
      payment_method: 'simulator_card',
    };
    const coreClient = {
      checkBookingPaymentAccess: vi.fn().mockResolvedValue({ bookingId, amountVnd: 90000 }),
      confirmPayment: vi.fn().mockResolvedValue({ bookingId, status: 'confirmed' }),
    };

    const conflictDb = createPaymentTestDb({
      first: (table) => (table === 'payments' ? existingPayment : null),
      insert: () => [],
    });
    await expect(processSimulatedPayment(conflictDb, {
      bookingId,
      paymentMethod: 'simulator_card',
      simulateOutcome: 'failed', // different outcome
      idempotencyKey: randomUUID(),
      actor: { type: 'customer', userId: randomUUID(), authVersion: 0 },
      coreClient,
    })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT', status: 409 });

    const priorDb = createPaymentTestDb({
      first: (table, ctx) => {
        if (table === 'payments' && ctx.filters.some((f) => f.idempotency_key)) return null;
        if (table === 'payments' && ctx.filters.some((f) => f.booking_id)) return { id: randomUUID(), status: 'succeeded' };
        return null;
      },
      insert: () => [],
    });
    await expect(processSimulatedPayment(priorDb, {
      bookingId,
      paymentMethod: 'simulator_card',
      simulateOutcome: 'succeeded',
      idempotencyKey: randomUUID(),
      actor: { type: 'customer', userId: randomUUID(), authVersion: 0 },
      coreClient,
    })).rejects.toMatchObject({ code: 'PAYMENT_ALREADY_PROCESSED', status: 409 });

    await expect(processSimulatedPayment(priorDb, {
      bookingId,
      paymentMethod: 'unsupported_method',
      simulateOutcome: 'succeeded',
      idempotencyKey: randomUUID(),
      actor: { type: 'customer', userId: randomUUID(), authVersion: 0 },
      coreClient,
    })).rejects.toMatchObject({ code: 'PAYMENT_METHOD_UNSUPPORTED', status: 400 });
  });

  it('triggers simulated refund when Core rejects confirmation with BOOKING_HOLD_EXPIRED and handles batch retry', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const refundInserts = [];
    const paymentRow = {
      id: paymentId,
      booking_id: bookingId,
      amount_vnd: 120000,
      status: 'succeeded',
      provider_reference: 'SIM_PAY_EXPIRED',
      paid_at: new Date('2026-12-12T12:00:00Z'),
      refunded_at: null,
      payment_method: 'simulator_card',
    };
    const outboxRow = {
      payment_id: paymentId,
      event_id: paymentId,
      status: 'pending',
      attempts: 0,
      payload: {
        bookingId,
        paymentId,
        eventId: paymentId,
        providerReference: 'SIM_PAY_EXPIRED',
        status: 'succeeded',
        amountVnd: 120000,
        paidAt: '2026-12-12T12:00:00.000Z',
      },
    };

    const db = createPaymentTestDb({
      first: (table) => {
        if (table === 'payment_confirmation_outbox') return outboxRow;
        if (table === 'payments') return paymentRow;
        return null;
      },
      select: (table) => (table === 'payment_confirmation_outbox' ? [{ payment_id: paymentId }] : []),
      insert: (table, row) => {
        if (table === 'payment_refunds') refundInserts.push(row);
        return [row];
      },
      update: (table, ctx) => {
        if (table === 'payment_confirmation_outbox' && ctx.patch.lease_token) {
          outboxRow.lease_token = ctx.patch.lease_token;
          outboxRow.status = ctx.patch.status;
        }
        return 1;
      },
    });
    const coreClient = {
      confirmPayment: vi.fn().mockRejectedValue(Object.assign(new Error('Hold expired'), { code: 'BOOKING_HOLD_EXPIRED', status: 409 })),
    };

    await expect(reconcilePaymentConfirmation(db, coreClient, paymentId))
      .rejects.toMatchObject({ code: 'BOOKING_HOLD_EXPIRED' });
    expect(refundInserts).toHaveLength(1);
    expect(refundInserts[0].refund_idempotency_key).toBe(`refund:${paymentId}`);

    // Batch runner swallows retry error and logs warning instead of crashing
    await expect(reconcilePendingPaymentConfirmations(db, coreClient, { limit: 5 })).resolves.toBeUndefined();
  });

  it('retrieves customer payment result and rejects invalid UUID / missing payment (404) / unconfigured coreClient (503)', async () => {
    const bookingId = randomUUID();
    const paymentId = randomUUID();
    const db = createPaymentTestDb({
      first: (table) => (table === 'payments' ? {
        id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'succeeded',
        provider_reference: 'SIM_1', paid_at: new Date('2026-12-12T12:00:00Z'), refunded_at: null, payment_method: 'momo',
      } : { status: 'confirmed' }),
      insert: () => [],
    });
    const coreClient = { checkBookingPaymentAccess: vi.fn().mockResolvedValue({ ok: true }) };

    const result = await getPaymentResult(db, coreClient, { bookingId, userId: randomUUID(), authVersion: 0 });
    expect(result.data).toMatchObject({ paymentId, status: 'succeeded', confirmationStatus: 'confirmed' });

    await expect(getPaymentResult(db, null, { bookingId, userId: randomUUID(), authVersion: 0 }))
      .rejects.toMatchObject({ code: 'CORE_CONFIRMATION_UNAVAILABLE', status: 503 });

    const missingDb = createPaymentTestDb({ first: () => null, insert: () => [] });
    await expect(getPaymentResult(missingDb, coreClient, { bookingId, userId: randomUUID(), authVersion: 0 }))
      .rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND', status: 404 });
    await expect(getPaymentResult(db, coreClient, { bookingId: 'not-uuid', userId: randomUUID(), authVersion: 0 }))
      .rejects.toMatchObject({ code: 'INVALID_BOOKING_ID', status: 400 });
  });

  it('processes internal refunds idempotently and rejects mismatch (404), non-refundable (409), conflict (409), and failed refund (422)', async () => {
    const paymentId = randomUUID();
    const bookingId = randomUUID();
    const refundKey = `refund:${paymentId.toLowerCase()}`;

    await expect(processInternalRefund(createPaymentTestDb({ first: () => null, insert: () => [] }), {
      idempotencyKey: 'wrong-prefix',
      paymentId,
      bookingId,
      amountVnd: 90000,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });

    // Happy refund creation
    const refundId = randomUUID();
    const okDb = createPaymentTestDb({
      first: (table) => {
        if (table === 'payment_refunds') return null;
        if (table === 'payments') return { id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'succeeded', refunded_at: null };
        return null;
      },
      insert: () => [{ id: refundId, payment_id: paymentId, status: 'succeeded', refund_reference: `SIM_REFUND_${paymentId}`, refunded_at: new Date('2026-12-12T12:00:00Z') }],
    });
    const ok = await processInternalRefund(okDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 90000 });
    expect(ok).toMatchObject({ refundId, paymentId, status: 'refunded' });

    // Idempotent replay
    const replayDb = createPaymentTestDb({
      first: (table) => {
        if (table === 'payment_refunds') return { id: refundId, payment_id: paymentId, status: 'succeeded', refund_reference: 'SIM', refunded_at: new Date('2026-12-12T12:00:00Z') };
        if (table === 'payments') return { id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'refunded', refunded_at: new Date('2026-12-12T12:00:00Z') };
        return null;
      },
      insert: () => [],
    });
    expect(await processInternalRefund(replayDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 90000 }))
      .toMatchObject({ refundId, status: 'refunded' });

    // Replay with mismatched amount -> 409 IDEMPOTENCY_CONFLICT
    await expect(processInternalRefund(replayDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 50000 }))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT', status: 409 });

    // Prior failed refund -> 422 REFUND_FAILED
    const failedRefDb = createPaymentTestDb({
      first: (table) => {
        if (table === 'payment_refunds') return { id: refundId, payment_id: paymentId, status: 'failed' };
        if (table === 'payments') return { id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'succeeded' };
        return null;
      },
      insert: () => [],
    });
    await expect(processInternalRefund(failedRefDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 90000 }))
      .rejects.toMatchObject({ code: 'REFUND_FAILED', status: 422 });

    // Non-refundable payment status -> 409 PAYMENT_NOT_REFUNDABLE
    const nonRefDb = createPaymentTestDb({
      first: (table) => (table === 'payments' ? { id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'failed' } : null),
      insert: () => [],
    });
    await expect(processInternalRefund(nonRefDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 90000 }))
      .rejects.toBeInstanceOf(PaymentServiceError);

    // Payment booking/amount mismatch -> 404 PAYMENT_BOOKING_MISMATCH
    const mismatchDb = createPaymentTestDb({
      first: (table) => (table === 'payments' ? { id: paymentId, booking_id: randomUUID(), amount_vnd: 90000, status: 'succeeded' } : null),
      insert: () => [],
    });
    await expect(processInternalRefund(mismatchDb, { idempotencyKey: refundKey, paymentId, bookingId, amountVnd: 90000 }))
      .rejects.toMatchObject({ code: 'PAYMENT_BOOKING_MISMATCH', status: 404 });
  });
});

describe('payment-app & internal refund HTTP endpoints (Supertest)', () => {
  function setupPaymentApp({ db = null } = {}) {
    const core = generateKeyPairSync('ed25519');
    const payment = generateKeyPairSync('ed25519');
    const coreIdentity = createServiceIdentity({
      service: 'core-service',
      privateKey: core.privateKey,
      peerPublicKey: payment.publicKey,
    });
    const paymentIdentity = createServiceIdentity({
      service: 'payment-service',
      privateKey: payment.privateKey,
      peerPublicKey: core.publicKey,
    });
    const app = createPaymentApp({
      database: db,
      jwtSecret: TEST_JWT_SECRET,
      internalApiKey: TEST_INTERNAL_KEY,
      paymentSimulatorEnabled: true,
    });
    app.locals.serviceIdentity = paymentIdentity;
    return { app, coreIdentity };
  }

  it('serves /api/v1/health (200), /api/v1/ready (200 / 503), invalid JSON (400), and unknown routes (404)', async () => {
    const { app: noDbApp } = setupPaymentApp({ db: null });
    expect((await request(noDbApp).get('/api/v1/health')).status).toBe(200);
    expect((await request(noDbApp).get('/api/v1/ready')).status).toBe(503);

    const badJson = await request(noDbApp)
      .post('/api/v1/payments/process')
      .set('Content-Type', 'application/json')
      .send('{not-json');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_JSON');

    const notFound = await request(noDbApp).get('/api/v1/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.headers['cache-control']).toBe('no-store');

    const okDb = createPaymentTestDb({ first: () => null, insert: () => [] });
    const { app: readyApp } = setupPaymentApp({ db: okDb });
    expect((await request(readyApp).get('/api/v1/ready')).status).toBe(200);

    const failDb = createPaymentTestDb({ first: () => null, insert: () => [], raw: async () => { throw new Error('pg down'); } });
    const { app: failApp } = setupPaymentApp({ db: failDb });
    expect((await request(failApp).get('/api/v1/ready')).status).toBe(503);
  });

  it('handles POST /internal/v1/payments/refund across 401, 400, 503, 404, and 200', async () => {
    const paymentId = randomUUID();
    const bookingId = randomUUID();
    const refundKey = `refund:${paymentId}`;

    const { app: noDbApp, coreIdentity } = setupPaymentApp({ db: null });
    const validHeaders = {
      'X-Internal-Api-Key': TEST_INTERNAL_KEY,
      [SERVICE_TOKEN_HEADER]: coreIdentity.issue(SERVICE_SCOPES.refund),
      'Idempotency-Key': refundKey,
    };

    // Unauthenticated -> 401
    expect((await request(noDbApp).post('/internal/v1/payments/refund').send({})).status).toBe(401);

    // Invalid body -> 400
    const badBody = await request(noDbApp)
      .post('/internal/v1/payments/refund')
      .set(validHeaders)
      .send({ paymentId: 'bad', bookingId, amountVnd: -5 });
    expect(badBody.status).toBe(400);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');

    // No DB -> 503
    const noDb = await request(noDbApp)
      .post('/internal/v1/payments/refund')
      .set(validHeaders)
      .send({ paymentId, bookingId, amountVnd: 90000 });
    expect(noDb.status).toBe(503);
    expect(noDb.body.error.code).toBe('PAYMENT_UNAVAILABLE');

    // Missing payment -> 404
    const missingDb = createPaymentTestDb({ first: () => null, insert: () => [] });
    const { app: missingApp, coreIdentity: coreId2 } = setupPaymentApp({ db: missingDb });
    const notFound = await request(missingApp)
      .post('/internal/v1/payments/refund')
      .set({
        'X-Internal-Api-Key': TEST_INTERNAL_KEY,
        [SERVICE_TOKEN_HEADER]: coreId2.issue(SERVICE_SCOPES.refund),
        'Idempotency-Key': refundKey,
      })
      .send({ paymentId, bookingId, amountVnd: 90000 });
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('PAYMENT_NOT_FOUND');

    // Successful refund -> 200
    const refundId = randomUUID();
    const okDb = createPaymentTestDb({
      first: (table) => (table === 'payments' ? { id: paymentId, booking_id: bookingId, amount_vnd: 90000, status: 'succeeded', refunded_at: null } : null),
      insert: () => [{ id: refundId, payment_id: paymentId, status: 'succeeded', refund_reference: `SIM_REFUND_${paymentId}`, refunded_at: new Date('2026-12-12T12:00:00Z') }],
    });
    const { app: okApp, coreIdentity: coreId3 } = setupPaymentApp({ db: okDb });
    const okRes = await request(okApp)
      .post('/internal/v1/payments/refund')
      .set({
        'X-Internal-Api-Key': TEST_INTERNAL_KEY,
        [SERVICE_TOKEN_HEADER]: coreId3.issue(SERVICE_SCOPES.refund),
        'Idempotency-Key': refundKey,
      })
      .send({ paymentId, bookingId, amountVnd: 90000 });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toMatchObject({ refundId, paymentId, status: 'refunded' });
  });

  it('rejects unauthenticated or non-customer GET /api/v1/payments/:bookingId with 401/403', async () => {
    const { app } = setupPaymentApp({ db: null });
    expect((await request(app).get(`/api/v1/payments/${randomUUID()}`)).status).toBe(401);
    const adminRes = await request(app)
      .get(`/api/v1/payments/${randomUUID()}`)
      .set('Authorization', bearer({ role: 'admin' }));
    expect(adminRes.status).toBe(403);
  });

  it('handles POST /internal/v1/payments/booking-history across 401, 400, 503, and 200', async () => {
    const bookingId = randomUUID();
    const hmacSecret = 'test-only-payment-hmac-secret-32-chars-minimum-1234';
    const path = '/internal/v1/payments/booking-history';

    function signHistoryHeaders(coreIdentity, body, scope = SERVICE_SCOPES.paymentHistory) {
      const eventId = randomUUID();
      const requestId = randomUUID();
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = signInternalRequest({
        body,
        eventId,
        timestamp,
        method: 'POST',
        path,
        source: 'core-service',
      }, hmacSecret);
      return {
        'Content-Type': 'application/json',
        'X-Internal-Api-Key': TEST_INTERNAL_KEY,
        [SERVICE_TOKEN_HEADER]: coreIdentity.issue(scope),
        'X-Internal-Source': 'core-service',
        'X-Internal-Event-Id': eventId,
        'X-Internal-Timestamp': timestamp,
        'X-Internal-Signature': signature,
        'X-Request-Id': requestId,
        'X-Internal-Request-Id-Proof': signRequestCorrelation(hmacSecret, signature, requestId),
      };
    }

    const { app: noDbApp, coreIdentity: id1 } = setupPaymentApp({ db: null });
    noDbApp.locals.internalHmacSecret = hmacSecret;
    const validBody = JSON.stringify({ bookingIds: [bookingId] });

    // 401 missing internal auth
    expect((await request(noDbApp).post(path).set('Content-Type', 'application/json').send(validBody)).status).toBe(401);

    // 400 validation error (empty bookingIds)
    const badBody = JSON.stringify({ bookingIds: [] });
    const badRes = await request(noDbApp).post(path).set(signHistoryHeaders(id1, badBody)).send(badBody);
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    // 503 missing DB
    const noDbRes = await request(noDbApp).post(path).set(signHistoryHeaders(id1, validBody)).send(validBody);
    expect(noDbRes.status).toBe(503);
    expect(noDbRes.body.error.code).toBe('PAYMENT_UNAVAILABLE');

    // 200 success with distinctOn mock chain
    const rows = [{ booking_id: bookingId, status: 'succeeded', confirmation_status: 'completed' }];
    const okDb = () => ({
      distinctOn: () => ({
        leftJoin: () => ({
          whereIn: () => ({
            orderBy: () => ({
              orderBy: () => ({
                orderBy: () => ({
                  select: async () => rows,
                }),
              }),
            }),
          }),
        }),
      }),
    });
    const { app: okApp, coreIdentity: id2 } = setupPaymentApp({ db: okDb });
    okApp.locals.internalHmacSecret = hmacSecret;
    const okRes = await request(okApp).post(path).set(signHistoryHeaders(id2, validBody)).send(validBody);
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({
      data: [{ bookingId, payment: { status: 'succeeded', confirmationStatus: 'completed' } }],
    });
  });
});
