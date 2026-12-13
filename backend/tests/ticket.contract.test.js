import { describe, it, expect } from 'vitest';

import {
  BOOKING_STATUS,
  TICKET_STATUS,
  sampleConfirmedBooking,
  isConfirmedBookingPayload,
  canTransitionTicket,
  CANCELLATION_INTENT_STATUS,
  CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES,
} from '../src/modules/ticket/ticket.contract.js';

describe('D-03 Ticket contract', () => {
  it('accepts a valid confirmed booking payload', () => {
    expect(
      isConfirmedBookingPayload(sampleConfirmedBooking),
    ).toBe(true);
  });

  it('rejects a pending booking', () => {
    const payload = {
      ...sampleConfirmedBooking,
      status: BOOKING_STATUS.PENDING,
    };

    expect(isConfirmedBookingPayload(payload)).toBe(false);
  });

  it('rejects invalid booking IDs', () => {
    const payload = {
      ...sampleConfirmedBooking,
      bookingId: 'invalid-id',
    };

    expect(isConfirmedBookingPayload(payload)).toBe(false);
  });

  it('rejects empty bookingSeatIds', () => {
    const payload = {
      ...sampleConfirmedBooking,
      bookingSeatIds: [],
    };

    expect(isConfirmedBookingPayload(payload)).toBe(false);
  });

  it('rejects duplicate bookingSeatIds', () => {
    const seatId = sampleConfirmedBooking.bookingSeatIds[0];

    const payload = {
      ...sampleConfirmedBooking,
      bookingSeatIds: [seatId, seatId],
    };

    expect(isConfirmedBookingPayload(payload)).toBe(false);
  });

  it('allows valid ticket transitions', () => {
    expect(
      canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.USED),
    ).toBe(true);

    expect(
      canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.CANCELLED),
    ).toBe(true);
  });

  it('rejects invalid ticket transitions', () => {
    expect(
      canTransitionTicket(TICKET_STATUS.USED, TICKET_STATUS.VALID),
    ).toBe(false);

    expect(
      canTransitionTicket(TICKET_STATUS.CANCELLED, TICKET_STATUS.USED),
    ).toBe(false);

    expect(
      canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.VALID),
    ).toBe(false);
  });

  it('defines durable cancellation intent states', () => {
    expect(CANCELLATION_INTENT_STATUS.REFUND_PENDING).toBe('refund_pending');
    expect(CANCELLATION_INTENT_STATUS.REFUNDED).toBe('refunded');
    expect(CANCELLATION_INTENT_STATUS.FAILED).toBe('failed');
    expect(CANCELLATION_INTENT_STATUS.COMPLETED).toBe('completed');
    expect(CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES).toEqual([
      CANCELLATION_INTENT_STATUS.PREPARING,
      CANCELLATION_INTENT_STATUS.REFUND_PENDING,
      CANCELLATION_INTENT_STATUS.REFUNDED,
    ]);
  });
});

describe('Ticket contract regressions #77 and #78', () => {
  const seatId = 'abcdefab-1234-4abc-8def-abcdefabcdef';
  const anotherSeatId = 'abcdefab-1234-4abc-8def-abcdefabcdea';

  it('rejects case-insensitive duplicate bookingSeatIds (#77)', () => {
    for (const ids of [
      [seatId, seatId.toUpperCase()],
      [seatId.toUpperCase(), seatId],
      [seatId, anotherSeatId, seatId.toUpperCase()],
    ]) {
      expect(isConfirmedBookingPayload({
        ...sampleConfirmedBooking,
        bookingSeatIds: ids,
      })).toBe(false);
    }
  });

  it('accepts distinct UUIDs regardless of case', () => {
    expect(isConfirmedBookingPayload({
      ...sampleConfirmedBooking,
      bookingSeatIds: [seatId.toUpperCase(), anotherSeatId],
    })).toBe(true);
  });

  it('rejects malformed UUIDs without throwing', () => {
    expect(isConfirmedBookingPayload({
      ...sampleConfirmedBooking,
      bookingSeatIds: [seatId, 'invalid-uuid'],
    })).toBe(false);
  });

  it('returns false for inherited or non-string source states (#78)', () => {
    for (const from of [
      'constructor', '__proto__', 'toString', 'hasOwnProperty',
      'unknown', '', null, undefined, 0, ['valid'], { toString: () => 'valid' },
    ]) {
      expect(canTransitionTicket(from, TICKET_STATUS.USED)).toBe(false);
    }
  });

  it('rejects invalid targets and preserves terminal states', () => {
    for (const to of [null, undefined, 'constructor', '__proto__', 'unknown', ['used']]) {
      expect(canTransitionTicket(TICKET_STATUS.VALID, to)).toBe(false);
    }
    for (const from of [TICKET_STATUS.USED, TICKET_STATUS.CANCELLED]) {
      for (const to of Object.values(TICKET_STATUS)) {
        expect(canTransitionTicket(from, to)).toBe(false);
      }
    }
    expect(canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.USED)).toBe(true);
    expect(canTransitionTicket(TICKET_STATUS.VALID, TICKET_STATUS.CANCELLED)).toBe(true);
  });
});
