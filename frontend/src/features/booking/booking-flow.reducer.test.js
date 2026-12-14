import { describe, it, expect } from 'vitest';
import {
  initialBookingFlowState,
  bookingFlowReducer,
  createIdempotencyKey,
} from './booking-flow.reducer.js';

describe('bookingFlowReducer pure unit tests (>= 12 cases)', () => {
  it('1. toggle-seat updates selectedSeatIds, clears message, and resets bookingIdempotencyKey', () => {
    const start = { ...initialBookingFlowState, bookingIdempotencyKey: 'key-1', message: 'old error' };
    const next = bookingFlowReducer(start, { type: 'toggle-seat', selectedSeatIds: ['s1', 's2'] });
    expect(next.selectedSeatIds).toEqual(['s1', 's2']);
    expect(next.bookingIdempotencyKey).toBeNull();
    expect(next.message).toBe('');
  });

  it('2. set-combo updates product quantity and resets bookingIdempotencyKey', () => {
    const start = { ...initialBookingFlowState, combos: { p1: 1 }, bookingIdempotencyKey: 'key-1' };
    const next = bookingFlowReducer(start, { type: 'set-combo', productId: 'p2', quantity: 3 });
    expect(next.combos).toEqual({ p1: 1, p2: 3 });
    expect(next.bookingIdempotencyKey).toBeNull();
  });

  it('3. checkout advances step to checkout and clears message', () => {
    const next = bookingFlowReducer({ ...initialBookingFlowState, message: 'warn' }, { type: 'checkout' });
    expect(next.step).toBe('checkout');
    expect(next.message).toBe('');
  });

  it('4. booked transitions to payment with holdSeconds fallback (600) and attaches paymentIdempotencyKey', () => {
    const next = bookingFlowReducer(
      { ...initialBookingFlowState, draftOwnerUserId: 'u1', bookingIdempotencyKey: 'b-key' },
      { type: 'booked', booking: { bookingId: 'b1' }, paymentIdempotencyKey: 'p-key' },
    );
    expect(next.step).toBe('payment');
    expect(next.holdSeconds).toBe(600);
    expect(next.draftOwnerUserId).toBeNull();
    expect(next.bookingIdempotencyKey).toBeNull();
    expect(next.booking).toEqual({ bookingId: 'b1', paymentIdempotencyKey: 'p-key' });
  });

  it('5. tick clamps holdSeconds at 0 and never produces negative countdown', () => {
    expect(bookingFlowReducer(initialBookingFlowState, { type: 'tick', seconds: 45 }).holdSeconds).toBe(45);
    expect(bookingFlowReducer(initialBookingFlowState, { type: 'tick', seconds: -10 }).holdSeconds).toBe(0);
  });

  it('6. expired resets flow to seats when payment has NOT been attempted', () => {
    const active = {
      ...initialBookingFlowState,
      step: 'payment',
      selectedSeatIds: ['s1'],
      combos: { p1: 2 },
      booking: { bookingId: 'b1', paymentAttempted: false },
      holdSeconds: 5,
    };
    const next = bookingFlowReducer(active, { type: 'expired' });
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual([]);
    expect(next.combos).toEqual({});
    expect(next.booking).toBeNull();
    expect(next.message).toMatch(/hết hạn/i);
  });

  it('7. expired preserves booking state when paymentAttempted is true and force is falsy (Review Focus #4)', () => {
    const active = {
      ...initialBookingFlowState,
      step: 'payment',
      booking: { bookingId: 'b1', paymentAttempted: true, paymentIdempotencyKey: 'p-key' },
      holdSeconds: 10,
    };
    const next = bookingFlowReducer(active, { type: 'expired' });
    expect(next.step).toBe('payment');
    expect(next.booking).toEqual(active.booking);
    expect(next.holdSeconds).toBe(0);
    expect(next.message).toMatch(/idempotency/i);
  });

  it('8. expired with force=true resets flow even when paymentAttempted is true', () => {
    const active = {
      ...initialBookingFlowState,
      step: 'payment',
      booking: { bookingId: 'b1', paymentAttempted: true },
    };
    const next = bookingFlowReducer(active, { type: 'expired', force: true });
    expect(next.step).toBe('seats');
    expect(next.booking).toBeNull();
  });

  it('9. payment-attempt flags booking.paymentAttempted and stores paymentOutcome', () => {
    const active = { ...initialBookingFlowState, booking: { bookingId: 'b1' }, message: 'err' };
    const next = bookingFlowReducer(active, { type: 'payment-attempt', outcome: 'succeeded' });
    expect(next.booking).toEqual({ bookingId: 'b1', paymentAttempted: true, paymentOutcome: 'succeeded' });
    expect(next.message).toBe('');
  });

  it('10. payment transitions to result step with payment payload', () => {
    const next = bookingFlowReducer(initialBookingFlowState, { type: 'payment', payment: { status: 'succeeded' } });
    expect(next.step).toBe('result');
    expect(next.payment).toEqual({ status: 'succeeded' });
  });

  it('11. conflict returns to seats, clears selectedSeatIds/idempotencyKey, and surfaces message', () => {
    const active = { ...initialBookingFlowState, step: 'checkout', selectedSeatIds: ['s1'], bookingIdempotencyKey: 'k1', draftOwnerUserId: 'u1' };
    const next = bookingFlowReducer(active, { type: 'conflict', message: 'Ghế đã bị giữ.' });
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual([]);
    expect(next.bookingIdempotencyKey).toBeNull();
    expect(next.draftOwnerUserId).toBeNull();
    expect(next.message).toBe('Ghế đã bị giữ.');
  });

  it('12. clear-session, terminal-request-error, back-to-seats, reset-idempotency, detach-stale-draft-owner, restore, and default identity work cleanly', () => {
    const cleared = bookingFlowReducer({ ...initialBookingFlowState, selectedSeatIds: ['s1'] }, { type: 'clear-session' });
    expect(cleared.selectedSeatIds).toEqual([]);
    expect(cleared.message).toMatch(/Phiên Customer/i);

    const terminal = bookingFlowReducer({ ...initialBookingFlowState, step: 'checkout' }, { type: 'terminal-request-error', message: 'Lỗi không phục hồi' });
    expect(terminal.step).toBe('seats');
    expect(terminal.message).toBe('Lỗi không phục hồi');

    const back = bookingFlowReducer({ ...initialBookingFlowState, step: 'checkout', message: 'x' }, { type: 'back-to-seats' });
    expect(back.step).toBe('seats');
    expect(back.message).toBe('');

    const resetKey = bookingFlowReducer({ ...initialBookingFlowState, bookingIdempotencyKey: 'k1' }, { type: 'reset-idempotency' });
    expect(resetKey.bookingIdempotencyKey).toBeNull();

    const detached = bookingFlowReducer({ ...initialBookingFlowState, draftOwnerUserId: 'u1' }, { type: 'detach-stale-draft-owner' });
    expect(detached.draftOwnerUserId).toBeNull();

    const restored = bookingFlowReducer(initialBookingFlowState, { type: 'restore', payload: { selectedSeatIds: ['s9'] } });
    expect(restored.selectedSeatIds).toEqual(['s9']);

    expect(bookingFlowReducer(initialBookingFlowState, { type: 'unknown-action' })).toBe(initialBookingFlowState);
    expect(createIdempotencyKey()).toMatch(/^[0-9a-f-]{36}$/i);
  });
});
