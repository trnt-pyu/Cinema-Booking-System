export function createIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const initialBookingFlowState = {
  step: 'seats',
  selectedSeatIds: [],
  combos: {},
  draftOwnerUserId: null,
  bookingIdempotencyKey: null,
  booking: null,
  payment: null,
  message: '',
  holdSeconds: 0,
};

export function bookingFlowReducer(state, action) {
  switch (action.type) {
    case 'restore':
      return { ...state, ...action.payload };
    case 'clear-session':
      return { ...initialBookingFlowState, message: 'Phiên Customer đã thay đổi. Vui lòng chọn ghế và bắt đầu lại.' };
    case 'toggle-seat':
      return { ...state, selectedSeatIds: action.selectedSeatIds, bookingIdempotencyKey: null, message: '' };
    case 'set-combo':
      return {
        ...state,
        combos: { ...state.combos, [action.productId]: action.quantity },
        bookingIdempotencyKey: null,
      };
    case 'checkout':
      return { ...state, step: 'checkout', message: '' };
    case 'booked':
      return { ...state, step: 'payment', draftOwnerUserId: null, bookingIdempotencyKey: null, booking: { ...action.booking, paymentIdempotencyKey: action.paymentIdempotencyKey }, holdSeconds: action.booking.holdRemainingSeconds || 600, message: '' };
    case 'tick':
      return { ...state, holdSeconds: Math.max(0, action.seconds) };
    case 'expired':
      if (state.booking?.paymentAttempted && !action.force) {
        return {
          ...state,
          holdSeconds: 0,
          message: 'Thời gian giữ ghế đã hết. Payment đã được gửi; hãy kiểm tra lại trạng thái bằng cùng khóa idempotency.',
        };
      }
      return { ...state, step: 'seats', selectedSeatIds: [], combos: {}, draftOwnerUserId: null, bookingIdempotencyKey: null, booking: null, payment: null, holdSeconds: 0, message: 'Lượt giữ ghế đã hết hạn. Vui lòng chọn lại.' };
    case 'payment-attempt':
      return {
        ...state,
        booking: { ...state.booking, paymentAttempted: true, paymentOutcome: action.outcome },
        message: '',
      };
    case 'payment':
      return { ...state, step: 'result', payment: action.payment, message: '' };
    case 'message':
      return { ...state, message: action.message };
    case 'back-to-seats':
      return { ...state, step: 'seats', message: '' };
    case 'conflict':
      return { ...state, step: 'seats', selectedSeatIds: [], draftOwnerUserId: null, bookingIdempotencyKey: null, message: action.message };
    case 'terminal-request-error':
      return { ...initialBookingFlowState, message: action.message };
    case 'reset-idempotency':
      return { ...state, bookingIdempotencyKey: null };
    case 'detach-stale-draft-owner':
      return { ...state, draftOwnerUserId: null };
    default:
      return state;
  }
}
