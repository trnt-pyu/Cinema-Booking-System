import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPaymentReconciliationRunner } from '../src/payment-reconciliation-runner.js';
import { createPaymentShutdown } from '../src/payment-shutdown.js';

describe('Payment reconciliation runner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drains an active startup reconciliation and prevents later ticks', async () => {
    vi.useFakeTimers();
    let finishReconciliation;
    const reconcile = vi.fn(() => new Promise(resolve => {
      finishReconciliation = resolve;
    }));
    const logger = { error: vi.fn() };
    const runner = createPaymentReconciliationRunner({
      database: {},
      coreClient: {},
      logger,
      reconcile,
    });

    runner.start();
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledOnce());

    let drained = false;
    const stopping = runner.stop().then(() => { drained = true; });
    await Promise.resolve();
    expect(drained).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    finishReconciliation();
    await stopping;
    await vi.advanceTimersByTimeAsync(10000);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a failed reconciliation and still completes drain', async () => {
    const error = new Error('test failure');
    const logger = { error: vi.fn() };
    const runner = createPaymentReconciliationRunner({
      database: {},
      coreClient: {},
      logger,
      reconcile: vi.fn().mockRejectedValue(error),
    });

    runner.start();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledOnce());
    await expect(runner.stop()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'payment_reconciliation_startup_failure' }),
      'payment reconciliation failed',
    );
  });

  it('closes HTTP and drains reconciliation before destroying the database', async () => {
    let finishReconciliation;
    const reconciliation = {
      stop: vi.fn(() => new Promise(resolve => {
        finishReconciliation = resolve;
      })),
    };
    const database = { destroy: vi.fn() };
    const logger = { info: vi.fn(), error: vi.fn() };
    const server = { close: vi.fn(callback => callback()) };
    const shutdown = createPaymentShutdown({ server, reconciliation, database, logger });

    const first = shutdown('SIGTERM');
    const second = shutdown('SIGINT');
    expect(second).toBe(first);
    await Promise.resolve();
    expect(server.close).toHaveBeenCalledOnce();
    expect(database.destroy).not.toHaveBeenCalled();

    finishReconciliation();
    await first;
    expect(database.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the database open if HTTP shutdown fails', async () => {
    const error = new Error('server close failed');
    const database = { destroy: vi.fn() };
    const logger = { info: vi.fn(), error: vi.fn() };
    const shutdown = createPaymentShutdown({
      server: { close: callback => callback(error) },
      reconciliation: { stop: vi.fn().mockResolvedValue() },
      database,
      logger,
    });

    await expect(shutdown('SIGTERM')).rejects.toBe(error);
    expect(database.destroy).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'payment_server_shutdown_failure' }),
      'payment server shutdown failed',
    );
  });
});
