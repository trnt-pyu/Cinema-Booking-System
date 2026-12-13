import { z } from 'zod';

export const TICKET_STATUS = Object.freeze({
  VALID: 'valid',
  USED: 'used',
  CANCELLED: 'cancelled',
});

export const CANCELLATION_INTENT_STATUS = Object.freeze({
  PREPARING: 'preparing',
  REFUND_PENDING: 'refund_pending',
  REFUNDED: 'refunded',
  FAILED: 'failed',
  COMPLETED: 'completed',
});

export const CANCELLATION_INTENT_CHECKIN_BLOCKING_STATUSES = Object.freeze([
  CANCELLATION_INTENT_STATUS.PREPARING,
  CANCELLATION_INTENT_STATUS.REFUND_PENDING,
  CANCELLATION_INTENT_STATUS.REFUNDED,
]);

export const BOOKING_STATUS = Object.freeze({
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
});

// Các trạng thái được phép chuyển đổi.
export const TICKET_TRANSITIONS = Object.freeze({
  valid: Object.freeze(['used', 'cancelled']),
  used: Object.freeze([]),
  cancelled: Object.freeze([]),
});

// Contract đề xuất giữa Booking (Role C) và Ticket (Role D).
// Đây không phải dữ liệu được phép tin tưởng nếu chưa đối chiếu DB.
export const confirmedBookingSchema = z.object({
  bookingId: z.uuid(),
  referenceCode: z.string().trim().min(1).max(80),
  status: z.literal(BOOKING_STATUS.CONFIRMED),
  showtimeId: z.uuid(),
  bookingSeatIds: z.array(z.uuid()).min(1),
}).refine(
  (value) =>
    new Set(value.bookingSeatIds.map((id) => id.toLowerCase())).size ===
    value.bookingSeatIds.length,
  {
    message: 'Duplicate bookingSeatIds are not allowed',
    path: ['bookingSeatIds'],
  },
);

export const sampleConfirmedBooking = Object.freeze({
  bookingId: '11111111-1111-4111-8111-111111111111',
  referenceCode: 'BK-DEMO-001',
  status: BOOKING_STATUS.CONFIRMED,
  showtimeId: '22222222-2222-4222-8222-222222222222',
  bookingSeatIds: Object.freeze([
    '33333333-3333-4333-8333-333333333333',
  ]),
});

export function isConfirmedBookingPayload(value) {
  return confirmedBookingSchema.safeParse(value).success;
}

export function canTransitionTicket(from, to) {
  if (typeof from !== 'string' || !Object.hasOwn(TICKET_TRANSITIONS, from)) {
    return false;
  }

  return TICKET_TRANSITIONS[from].includes(to);
}
