import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { readStatementTimeout } from '../src/config/db.js';
import { createRecoveryWorker } from '../src/core-recovery-worker.js';
import { createCoreShutdown } from '../src/core-shutdown.js';
import {
  SERVICE_SCOPES,
  SERVICE_TOKEN_TTL,
  createServiceIdentity,
  loadServiceIdentity,
  createNotificationSender,
  createNotificationVerifier,
  loadNotificationSender,
  loadNotificationVerifier,
} from '../src/security/service-token.js';

describe('DB statement_timeout validation (pure unit)', () => {
  it('defaults to 10000ms and accepts bounded integer strings', () => {
    expect(readStatementTimeout({})).toBe(10000);
    expect(readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '100' })).toBe(100);
    expect(readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '60000' })).toBe(60000);
  });

  it('rejects 0, out-of-range, and non-numeric statement_timeout values', () => {
    expect(() => readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '0' })).toThrow('Invalid DB_STATEMENT_TIMEOUT_MS');
    expect(() => readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '99' })).toThrow('Invalid DB_STATEMENT_TIMEOUT_MS');
    expect(() => readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '60001' })).toThrow('Invalid DB_STATEMENT_TIMEOUT_MS');
    expect(() => readStatementTimeout({ DB_STATEMENT_TIMEOUT_MS: '1000ms' })).toThrow('Invalid DB_STATEMENT_TIMEOUT_MS');
  });
});

describe('Core recovery worker (pure unit)', () => {
  it('rejects invalid configuration', () => {
    expect(() => createRecoveryWorker({})).toThrow('Invalid recovery worker configuration');
    expect(() => createRecoveryWorker({ recover: () => {}, onError: () => {}, intervalMs: 0 })).toThrow();
  });

  it('skips overlapping ticks, reports errors safely, and drains active work on stop', async () => {
    let scheduledTick;
    const cancel = vi.fn();
    let releaseFirst;
    const recover = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { releaseFirst = resolve; }))
      .mockRejectedValueOnce(new Error('transient'));
    const onError = vi.fn().mockRejectedValue(new Error('logger down'));

    const worker = createRecoveryWorker({
      recover,
      onError,
      intervalMs: 100,
      schedule: (fn) => { scheduledTick = fn; return { unref: vi.fn() }; },
      cancel,
    });

    scheduledTick();
    scheduledTick(); // Must not overlap while active
    await Promise.resolve();
    expect(recover).toHaveBeenCalledTimes(1);

    const drainPromise = worker.drain();
    releaseFirst();
    await drainPromise;
    expect(cancel).toHaveBeenCalledTimes(1);

    // Further ticks after stop are ignored
    scheduledTick();
    expect(recover).toHaveBeenCalledTimes(1);

    // Verify error path reporting without unhandled rejection
    const worker2 = createRecoveryWorker({
      recover,
      onError,
      intervalMs: 100,
      schedule: (fn) => { scheduledTick = fn; return {}; },
      cancel: vi.fn(),
    });
    scheduledTick();
    await worker2.drain();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe('Core graceful shutdown (pure unit)', () => {
  it('stops workers, closes HTTP, drains delivery/workers, destroys DB, and deduplicates repeated signals', async () => {
    const order = [];
    const server = {
      close: vi.fn((cb) => { order.push('http.close'); cb(null); }),
      closeIdleConnections: vi.fn(() => order.push('http.closeIdle')),
    };
    const delivery = { drain: vi.fn(async () => { order.push('delivery.drain'); }) };
    const worker = {
      stop: vi.fn(() => order.push('worker.stop')),
      drain: vi.fn(async () => { order.push('worker.drain'); }),
    };
    const database = { destroy: vi.fn(async () => { order.push('db.destroy'); }) };
    const logger = { info: vi.fn(), error: vi.fn() };

    const shutdown = createCoreShutdown({ server, delivery, database, logger, workers: [worker] });
    const p1 = shutdown('SIGTERM');
    const p2 = shutdown('SIGINT');
    expect(p1).toBe(p2);
    await p1;

    expect(order[0]).toBe('worker.stop');
    expect(order).toContain('http.close');
    expect(order).toContain('delivery.drain');
    expect(order[order.length - 1]).toBe('db.destroy');
  });

  it('leaves DB open and aggregates errors when HTTP close fails', async () => {
    const server = {
      close: vi.fn((cb) => cb(new Error('close failed'))),
    };
    const delivery = { drain: vi.fn().mockRejectedValue(new Error('drain failed')) };
    const database = { destroy: vi.fn() };
    const logger = { info: vi.fn(), error: vi.fn() };

    const shutdown = createCoreShutdown({ server, delivery, database, logger });
    await expect(shutdown('SIGTERM')).rejects.toBeInstanceOf(AggregateError);
    expect(database.destroy).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ event: 'server_shutdown_failed', httpClosed: false, failureCount: 2 }));
  });
});

describe('Ed25519 Service Token Vitest parity (pure unit)', () => {
  it('issues/verifies Core<->Payment and Core->Notification tokens and rejects invalid keys/scopes/expiry', () => {
    const core = generateKeyPairSync('ed25519');
    const payment = generateKeyPairSync('ed25519');
    const env = {
      D12_CORE_PRIVATE_KEY: core.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      D12_CORE_PUBLIC_KEY: core.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
      D12_PAYMENT_PRIVATE_KEY: payment.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      D12_PAYMENT_PUBLIC_KEY: payment.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    };

    const coreId = loadServiceIdentity('core-service', env);
    const payId = loadServiceIdentity('payment-service', env);
    const now = 1_760_000_000;
    const refundToken = coreId.issue(SERVICE_SCOPES.refund, { now, ttl: SERVICE_TOKEN_TTL });
    expect(payId.verify(refundToken, SERVICE_SCOPES.refund, { now: now + 10 })).toEqual({
      issuer: 'core-service',
      audience: 'payment-service',
      scope: SERVICE_SCOPES.refund,
    });
    expect(() => payId.verify(refundToken, SERVICE_SCOPES.refund, { now: now + SERVICE_TOKEN_TTL + 1 })).toThrow('Invalid service token');
    expect(() => coreId.issue(SERVICE_SCOPES.paymentResult, { now })).toThrow('Invalid service token');

    // Same keypair for self and peer must be rejected
    expect(() => createServiceIdentity({
      service: 'core-service',
      privateKey: core.privateKey,
      peerPublicKey: core.publicKey,
    })).toThrow('Invalid service key configuration');

    const notifSender = loadNotificationSender(env);
    const notifVerifier = loadNotificationVerifier(env);
    const ticketToken = notifSender.issue(SERVICE_SCOPES.notificationTicket, { now });
    expect(notifVerifier.verify(ticketToken, SERVICE_SCOPES.notificationTicket, { now })).toEqual({
      issuer: 'core-service',
      audience: 'notification-service',
      scope: SERVICE_SCOPES.notificationTicket,
    });
    expect(() => notifVerifier.verify(ticketToken, SERVICE_SCOPES.notificationCancellation, { now })).toThrow('Invalid service token');
    expect(() => createNotificationSender(null)).toThrow();
    expect(() => createNotificationVerifier(null)).toThrow();
  });
});
