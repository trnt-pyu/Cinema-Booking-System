// Role D – D1–D4: chỉ định nghĩa trạng thái và payload tối thiểu.
// Logic phát hành vé, hash QR, kiểm tra ownership được làm ở D5–D16.
export const TICKET_STATUS = Object.freeze({
  VALID: 'valid',
  USED: 'used',
  CANCELLED: 'cancelled',
});

export const sampleConfirmedBooking = Object.freeze({
  bookingId: '00000000-0000-0000-0000-000000000001',
  referenceCode: 'DEMO-BOOKING-001',
  status: 'confirmed',
  showtimeId: '00000000-0000-0000-0000-000000000002',
  seatIds: ['00000000-0000-0000-0000-000000000003'],
});

// Không dùng mock này để cấp vé hoặc xác thực người dùng.
export function isConfirmedBookingPayload(value) {
  return value !== null && typeof value === 'object' &&
    typeof value.bookingId === 'string' &&
    value.status === 'confirmed' && Array.isArray(value.seatIds);
}
