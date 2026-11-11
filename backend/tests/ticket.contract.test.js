import { describe, it, expect } from 'vitest';
import { isConfirmedBookingPayload, sampleConfirmedBooking, TICKET_STATUS } from '../src/modules/ticket/ticket.contract.js';

describe('Role D ticket contract (foundation only)', () => {
  it('recognizes a mock confirmed booking payload', () => {
    expect(isConfirmedBookingPayload(sampleConfirmedBooking)).toBe(true);
  });
  it('rejects payment-pending payload', () => {
    expect(isConfirmedBookingPayload({ ...sampleConfirmedBooking, status: 'pending' })).toBe(false);
  });
  it('lists ticket states', () => {
    expect(TICKET_STATUS.USED).toBe('used');
  });
});
