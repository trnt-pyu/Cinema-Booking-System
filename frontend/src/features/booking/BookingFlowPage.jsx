import { useEffect, useMemo, useReducer, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Armchair, Check, ChevronLeft, Clock, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { ErrorState } from '../../components/common/ErrorState.jsx';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { Button } from '../../components/ui/button.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.jsx';
import { Input } from '../../components/ui/input.jsx';
import { Label } from '../../components/ui/label.jsx';
import { formatVnd } from '../../lib/format.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { PaymentResultPage } from '../payment/PaymentResultPage.jsx';
import { createBooking, getCustomerBookings, getProducts, getShowtimeSeats, processPayment } from './booking.api.js';

const STORAGE_PREFIX = 'cinema-booking-draft:';

function createIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function hasValidSeatPrice(seat) {
  return seat.amountVnd !== null
    && seat.amountVnd !== undefined
    && Number.isSafeInteger(Number(seat.amountVnd))
    && Number(seat.amountVnd) >= 0;
}

const guestSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên phải có ít nhất 2 ký tự.'),
  email: z.email('Email không hợp lệ.'),
  phone: z.string().trim().regex(/^0\d{8,10}$/, 'Số điện thoại không hợp lệ.'),
});

const initialState = {
  step: 'seats',
  selectedSeatIds: [],
  combos: {},
  booking: null,
  payment: null,
  message: '',
  holdSeconds: 0,
};

function reducer(state, action) {
  switch (action.type) {
    case 'restore':
      return { ...state, ...action.payload };
    case 'toggle-seat':
      return { ...state, selectedSeatIds: action.selectedSeatIds, message: '' };
    case 'set-combo':
      return {
        ...state,
        combos: { ...state.combos, [action.productId]: action.quantity },
      };
    case 'checkout':
      return { ...state, step: 'checkout', message: '' };
    case 'booked':
      return { ...state, step: 'payment', booking: { ...action.booking, paymentIdempotencyKey: action.paymentIdempotencyKey }, holdSeconds: action.booking.holdRemainingSeconds || 600, message: '' };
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
      return { ...state, step: 'seats', selectedSeatIds: [], combos: {}, booking: null, payment: null, holdSeconds: 0, message: 'Lượt giữ ghế đã hết hạn. Vui lòng chọn lại.' };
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
      return { ...state, step: 'seats', selectedSeatIds: [], message: action.message };
    default:
      return state;
  }
}

function removeDraft(showtimeId) {
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${showtimeId}`);
  } catch {
    // The flow remains usable if storage is blocked by the browser.
  }
}

function getInitialState(showtimeId, preselectedSeatIds = []) {
  if (!showtimeId || typeof window === 'undefined') return initialState;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(`${STORAGE_PREFIX}${showtimeId}`) || 'null');
    if (!saved) return { ...initialState, selectedSeatIds: preselectedSeatIds };
    if (saved.booking?.holdExpiresAt) {
      const stillHeld = new Date(saved.booking.holdExpiresAt).getTime() > Date.now();
      if (!stillHeld) {
        if (saved.booking.paymentAttempted) {
          const booking = {
            ...saved.booking,
            paymentIdempotencyKey: saved.booking.paymentIdempotencyKey || createIdempotencyKey(),
          };
          return {
            ...initialState,
            step: 'payment',
            booking,
            message: 'Thời gian giữ ghế đã hết sau khi gửi Payment. Hãy kiểm tra trạng thái bằng cùng giao dịch.',
          };
        }
        removeDraft(showtimeId);
        return {
          ...initialState,
          message: 'Phiên giữ ghế đã hết hạn khi bạn tải lại trang. Vui lòng chọn ghế lại.',
        };
      }
      const booking = {
        ...saved.booking,
        paymentIdempotencyKey: saved.booking.paymentIdempotencyKey || createIdempotencyKey(),
      };
      return {
        ...initialState,
        step: 'payment',
        booking,
        holdSeconds: Math.ceil((new Date(saved.booking.holdExpiresAt).getTime() - Date.now()) / 1000),
        message: `Đã khôi phục đơn ${saved.booking.referenceCode}. Ghế vẫn được giữ để bạn tiếp tục thanh toán.`,
      };
    }
    if (saved.booking || saved.holdExpiresAt) {
      removeDraft(showtimeId);
      return {
        ...initialState,
        message: 'Không thể khôi phục phiên thanh toán cũ. Vui lòng chọn và giữ ghế lại.',
      };
    }
    return {
      ...initialState,
      selectedSeatIds: preselectedSeatIds.length
        ? preselectedSeatIds
        : (Array.isArray(saved.selectedSeatIds) ? saved.selectedSeatIds : []),
      combos: saved.combos && typeof saved.combos === 'object' ? saved.combos : {},
    };
  } catch {
    removeDraft(showtimeId);
    return initialState;
  }
}

function useBookingTimer(booking, active, dispatch, showtimeId) {
  useEffect(() => {
    if (!active || !booking?.holdExpiresAt) return undefined;
    let timer;
    const update = () => {
      const seconds = Math.ceil((new Date(booking.holdExpiresAt).getTime() - Date.now()) / 1000);
      if (seconds <= 0) {
        if (!booking.paymentAttempted) removeDraft(showtimeId);
        dispatch({ type: 'expired' });
        if (timer) window.clearInterval(timer);
      } else {
        dispatch({ type: 'tick', seconds });
      }
    };
    timer = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(timer);
  }, [active, booking?.holdExpiresAt, booking?.paymentAttempted, dispatch, showtimeId]);
}

function SeatButton({ seat, selected, onToggle }) {
  const unavailable = seat.unavailableReason !== null;
  return (
    <button
      type="button"
      aria-label={`Ghế ${seat.seatLabel}, ${seat.status}`}
      aria-pressed={selected}
      disabled={unavailable}
      title={seat.unavailableReason || undefined}
      onClick={() => onToggle(seat)}
      className={`relative h-10 min-w-10 rounded-md border text-xs font-bold transition sm:h-11 sm:min-w-11 ${
        unavailable
          ? seat.status === 'sold'
            ? 'cursor-not-allowed border-slate-300 bg-slate-700 text-white'
            : 'cursor-not-allowed border-slate-300 bg-slate-300 text-slate-500'
          : selected
            ? 'border-blue-700 bg-blue-600 text-white shadow-md'
            : seat.seatType === 'couple'
              ? 'border-pink-300 bg-pink-100 text-pink-900 hover:bg-pink-200'
              : seat.seatType === 'vip'
                ? 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
                : 'border-slate-300 bg-white text-slate-800 hover:border-blue-400'
      }`}
    >
      {selected && <Check className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-blue-700 p-0.5 text-white" />}
      {seat.seatLabel}
    </button>
  );
}

function SeatStep({ seats, selectedSeatIds, onToggle, onContinue }) {
  const seatsById = useMemo(() => new Map(seats.map((seat) => [seat.seatId, seat])), [seats]);
  const displaySeats = useMemo(() => seats.map((seat) => {
    let unavailableReason = null;
    if (seat.status === 'held') unavailableReason = 'Ghế đang được giữ';
    else if (seat.status === 'sold') unavailableReason = 'Ghế đã bán';
    else if (seat.status !== 'available') unavailableReason = 'Ghế không còn trống';
    else if (seat.amountVnd == null) unavailableReason = 'Ghế chưa được cấu hình giá';
    if (seat.couplePairId) {
      const partner = seatsById.get(seat.couplePairId);
      if (
        !partner
        || partner.couplePairId !== seat.seatId
        || partner.seatType !== 'couple'
        || partner.status !== 'available'
        || partner.amountVnd == null
      ) {
        unavailableReason = 'Ghế đôi phải được chọn theo cặp còn trống';
      }
    }
    return { ...seat, unavailableReason };
  }), [seats, seatsById]);
  const rows = useMemo(() => {
    const grouped = new Map();
    displaySeats.forEach((seat) => {
      const row = grouped.get(seat.rowLabel) || [];
      row.push(seat);
      grouped.set(seat.rowLabel, row);
    });
    return [...grouped.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([row, rowSeats]) => [row, rowSeats.sort((left, right) => left.seatNumber - right.seatNumber)]);
  }, [displaySeats]);
  const selected = displaySeats.filter((seat) => (
    selectedSeatIds.includes(seat.seatId) && seat.unavailableReason === null
  ));
  const total = selected.reduce((sum, seat) => sum + Number(seat.amountVnd || 0), 0);

  if (seats.length === 0) return <EmptyState title="Suất chiếu chưa có sơ đồ ghế" description="Vui lòng chọn một suất chiếu khác." />;
  return (
    <>
      <Card>
        <CardHeader className="border-b border-slate-100">
          <CardTitle className="flex items-center gap-2 text-base"><Armchair className="h-5 w-5 text-blue-600" />Chọn ghế</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-4 sm:p-6">
          <div className="mx-auto mb-8 h-2 max-w-lg rounded-[100%] bg-linear-to-b from-blue-300 to-slate-200 shadow-[0_12px_28px_rgba(59,130,246,0.25)]" aria-label="Màn hình chiếu" />
          <div className="mx-auto w-max min-w-full space-y-2">
            {rows.map(([row, rowSeats]) => (
              <div key={row} className="flex items-center justify-center gap-2">
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-slate-400">{row}</span>
                <div className="flex gap-1.5 sm:gap-2">
                  {rowSeats.map((seat) => (
                    <SeatButton key={seat.seatId} seat={seat} selected={selectedSeatIds.includes(seat.seatId)} onToggle={onToggle} />
                  ))}
                </div>
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-slate-400">{row}</span>
              </div>
            ))}
          </div>
          <div className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <span><i className="mr-1 inline-block h-3 w-3 rounded border border-slate-300 bg-white" />Trống</span>
            <span><i className="mr-1 inline-block h-3 w-3 rounded bg-blue-600" />Đang chọn</span>
            <span><i className="mr-1 inline-block h-3 w-3 rounded bg-slate-300" />Đang giữ</span>
            <span><i className="mr-1 inline-block h-3 w-3 rounded bg-slate-700" />Đã bán</span>
            <span><i className="mr-1 inline-block h-3 w-3 rounded bg-amber-100" />VIP</span>
            <span><i className="mr-1 inline-block h-3 w-3 rounded bg-pink-100" />Ghế đôi</span>
          </div>
        </CardContent>
      </Card>
      <Summary selected={selected} total={total} action={(
        <Button type="button" className="w-full" disabled={selected.length === 0} onClick={onContinue}>
          Chọn combo & thông tin
        </Button>
      )} />
    </>
  );
}

function Summary({ selected, total, action }) {
  return (
    <Card className="border-blue-200">
      <CardHeader className="pb-3"><CardTitle className="text-base">Tóm tắt đặt chỗ</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="text-sm">
          <span className="text-slate-500">Ghế:</span>{' '}
          <strong>{selected.length ? selected.map((seat) => seat.seatLabel).join(', ') : 'Chưa chọn'}</strong>
        </div>
        <div className="flex items-end justify-between border-t border-slate-100 pt-4">
          <span className="text-sm text-slate-500">Tạm tính</span>
          <strong className="text-lg text-blue-700">{formatVnd(total)}</strong>
        </div>
        {action}
      </CardContent>
    </Card>
  );
}

function CheckoutStep({ products, selected, combos, customer, holdMutation, onBack, onSubmit, onQuantityChange }) {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(guestSchema),
    defaultValues: { fullName: '', email: '', phone: '' },
  });
  const seatTotal = selected.reduce((sum, seat) => sum + Number(seat.amountVnd || 0), 0);
  const comboTotal = products.reduce((sum, product) => sum + product.priceVnd * (combos[product.productId] || 0), 0);
  const submit = customer ? onSubmit : handleSubmit((guestInfo) => onSubmit(guestInfo));

  return (
    <form onSubmit={customer ? (event) => { event.preventDefault(); onSubmit(); } : submit} className="space-y-5" noValidate>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShoppingBasket className="h-5 w-5 text-blue-600" />Bắp nước & combo</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {products.length === 0 ? <p className="text-sm text-slate-500">Hiện không có sản phẩm kèm.</p> : products.map((product) => {
            const quantity = combos[product.productId] || 0;
            return (
              <div key={product.productId} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
                <div>
                  <p className="font-semibold text-slate-900">{product.name}</p>
                  <p className="mt-1 text-sm text-blue-700">{formatVnd(product.priceVnd)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" size="icon" aria-label={`Giảm ${product.name}`} disabled={quantity === 0} onClick={() => onQuantityChange(product.productId, Math.max(0, quantity - 1))}>
                    <Minus />
                  </Button>
                  <span className="w-6 text-center text-sm font-bold" aria-label={`Số lượng ${product.name}`}>{quantity}</span>
                  <Button type="button" variant="secondary" size="icon" aria-label={`Tăng ${product.name}`} disabled={quantity >= 10} onClick={() => onQuantityChange(product.productId, Math.min(10, quantity + 1))}>
                    <Plus />
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
      {!customer && (
        <Card>
          <CardHeader><CardTitle className="text-base">Thông tin khách hàng</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="fullName">Họ và tên</Label>
              <Input id="fullName" {...register('fullName')} autoComplete="name" aria-invalid={Boolean(errors.fullName)} />
              {errors.fullName && <p className="mt-1 text-xs text-red-600">{errors.fullName.message}</p>}
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" {...register('email')} autoComplete="email" aria-invalid={Boolean(errors.email)} />
              {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
            </div>
            <div>
              <Label htmlFor="phone">Số điện thoại</Label>
              <Input id="phone" type="tel" {...register('phone')} autoComplete="tel" aria-invalid={Boolean(errors.phone)} />
              {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
            </div>
          </CardContent>
        </Card>
      )}
      <Card className="border-blue-200">
        <CardContent className="space-y-3 p-6">
          <div className="flex justify-between text-sm"><span>Vé ({selected.length})</span><span>{formatVnd(seatTotal)}</span></div>
          <div className="flex justify-between text-sm"><span>Combo</span><span>{formatVnd(comboTotal)}</span></div>
          <div className="flex justify-between border-t border-slate-200 pt-3 text-lg font-bold"><span>Tổng cộng</span><span className="text-blue-700">{formatVnd(seatTotal + comboTotal)}</span></div>
          <p className="text-xs text-slate-500">Sau bước này, ghế được giữ trong 10 phút. Không cần đăng nhập cho khách.</p>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <Button type="button" variant="secondary" onClick={onBack}><ChevronLeft />Quay lại ghế</Button>
            <Button type="submit" disabled={holdMutation.isPending}>{holdMutation.isPending ? 'Đang giữ ghế...' : 'Giữ ghế & thanh toán'}</Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

function PaymentStep({ holdSeconds, booking, mutation, onPay, customerToken, restoringSession }) {
  const sessionRequired = !booking.guestCheckoutToken && !customerToken;
  const canCheckPendingPayment = booking.paymentAttempted
    && ['succeeded', 'failed'].includes(booking.paymentOutcome);

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Thanh toán giả lập</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between rounded-xl bg-amber-50 p-4 text-amber-900">
          <span className="flex items-center gap-2 text-sm font-semibold"><Clock className="h-5 w-5" />Thời gian giữ ghế</span>
          <strong className="font-mono text-xl" role="timer">{String(Math.floor(holdSeconds / 60)).padStart(2, '0')}:{String(holdSeconds % 60).padStart(2, '0')}</strong>
        </div>
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-sm text-slate-500">Mã booking</p>
          <p className="font-mono font-bold">{booking.referenceCode}</p>
          <p className="mt-3 text-sm text-slate-500">Số tiền xác nhận</p>
          <p className="text-xl font-bold text-blue-700">{formatVnd(booking.totalAmountVnd)}</p>
        </div>
        {sessionRequired && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {restoringSession
              ? 'Đang khôi phục phiên Customer để tiếp tục thanh toán...'
              : 'Phiên Customer đã hết hạn. Hãy đăng nhập lại, sau đó mở lại suất chiếu này trước khi phiên giữ ghế kết thúc.'}
          </div>
        )}
        <p className="text-sm text-slate-600">Trang này mô phỏng hai kết quả từ cổng thanh toán. Chỉ kết quả thành công được backend xác nhận mới hiển thị vé đã phát hành.</p>
        {canCheckPendingPayment ? (
          <div className="space-y-2">
            <p className="text-sm text-amber-800">Payment đã được gửi. Kiểm tra lại bằng cùng Idempotency-Key; không chọn một kết quả mới hoặc tạo giao dịch khác.</p>
            <Button type="button" disabled={mutation.isPending || sessionRequired} onClick={() => onPay(booking.paymentOutcome)}>
              {mutation.isPending ? 'Đang kiểm tra...' : 'Kiểm tra trạng thái thanh toán'}
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Button type="button" variant="secondary" disabled={mutation.isPending || holdSeconds === 0 || sessionRequired} onClick={() => onPay('failed')}>Mô phỏng thất bại</Button>
            <Button type="button" disabled={mutation.isPending || holdSeconds === 0 || sessionRequired} onClick={() => onPay('succeeded')}>{mutation.isPending ? 'Đang xác nhận...' : 'Thanh toán thành công'}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function BookingFlowPage() {
  const [params] = useSearchParams();
  const showtimeId = params.get('showtimeId');
  const { user, token, restoring = false } = useAuth();
  const customer = user?.role === 'customer' ? user : null;
  const customerToken = customer ? token : null;
  const queryClient = useQueryClient();
  const bookingIdempotencyKey = useRef(null);
  const preselectedSeatIds = (params.get('seatIds') || '')
    .split(',')
    .filter((id) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id));
  const restored = useRef(getInitialState(showtimeId, preselectedSeatIds));
  const [state, dispatch] = useReducer(reducer, restored.current);
  useBookingTimer(state.booking, state.step === 'payment', dispatch, showtimeId);

  const seatsQuery = useQuery({
    queryKey: ['showtime-seats', showtimeId],
    queryFn: () => getShowtimeSeats(showtimeId),
    enabled: Boolean(showtimeId) && state.step === 'seats',
    refetchInterval: 15000,
  });
  const productsQuery = useQuery({ queryKey: ['booking-products'], queryFn: getProducts, enabled: state.step === 'checkout' });

  useEffect(() => {
    if (!showtimeId || state.booking) return;
    const hasDraft = state.selectedSeatIds.length > 0
      || Object.values(state.combos).some((quantity) => quantity > 0);
    if (!hasDraft) {
      removeDraft(showtimeId);
      return;
    }
    try {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${showtimeId}`, JSON.stringify({
        selectedSeatIds: state.selectedSeatIds,
        combos: state.combos,
      }));
    } catch {
      // A blocked storage API must not interrupt checkout.
    }
  }, [showtimeId, state.booking, state.selectedSeatIds, state.combos]);

  useEffect(() => {
    if (!showtimeId || state.step !== 'seats' || state.booking || state.selectedSeatIds.length || Object.keys(state.combos).length) return;
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${showtimeId}`);
  }, [showtimeId, state.booking, state.combos, state.selectedSeatIds.length, state.step]);

  const holdMutation = useMutation({
    mutationFn: (guestInfo) => {
      const idempotencyKey = bookingIdempotencyKey.current || (bookingIdempotencyKey.current = createIdempotencyKey());
      return createBooking({
        showtimeId,
        seatIds: state.selectedSeatIds,
        combos: Object.entries(state.combos).filter(([, quantity]) => quantity > 0).map(([productId, quantity]) => ({ productId, quantity })),
        ...(!customer ? { guestInfo } : {}),
      }, customerToken, idempotencyKey);
    },
    onSuccess: (booking) => {
      bookingIdempotencyKey.current = null;
      const paymentIdempotencyKey = createIdempotencyKey();
      const bookingWithPaymentKey = { ...booking, paymentIdempotencyKey };
      try {
        window.sessionStorage.setItem(`${STORAGE_PREFIX}${showtimeId}`, JSON.stringify({ booking: bookingWithPaymentKey }));
      } catch {
        // The active payment step still works for this page lifetime.
      }
      dispatch({ type: 'booked', booking: bookingWithPaymentKey, paymentIdempotencyKey });
      queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
    },
    onError: (error) => {
      if (error.status === 409) {
        bookingIdempotencyKey.current = null;
        dispatch({ type: 'conflict', message: 'Một hoặc nhiều ghế vừa được người khác giữ. Sơ đồ đã được cập nhật, hãy chọn lại.' });
        queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
        return;
      }
      dispatch({ type: 'message', message: error.message });
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (simulateOutcome) => processPayment({
      bookingId: state.booking.bookingId,
      simulateOutcome,
      token: customerToken,
      guestCheckoutToken: state.booking.guestCheckoutToken,
      idempotencyKey: state.booking.paymentIdempotencyKey,
    }),
    onSuccess: (payment) => {
      const confirmationComplete = payment.confirmationStatus === 'completed';
      const terminal = payment.status === 'refunded'
        || (confirmationComplete && ['succeeded', 'failed'].includes(payment.status))
        || (payment.status === 'cancelled' && payment.paymentStatus === 'failed');
      if (!terminal) {
        dispatch({ type: 'message', message: 'Thanh toán đã được ghi nhận. Booking đang chờ Core xác nhận; hãy thử lại bằng cùng giao dịch.' });
        return;
      }
      removeDraft(showtimeId);
      dispatch({ type: 'payment', payment });
    },
    onError: (error) => {
      if (['BOOKING_HOLD_EXPIRED', 'SEAT_HOLD_LOST'].includes(error.code)) {
        removeDraft(showtimeId);
        dispatch({ type: 'expired', force: true });
        queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
        return;
      }
      dispatch({ type: 'message', message: error.message });
    },
  });

  const seats = seatsQuery.data || [];
  const selected = seats.filter((seat) => state.selectedSeatIds.includes(seat.seatId));
  useEffect(() => {
    if (state.step !== 'seats' || state.selectedSeatIds.length === 0 || seats.length === 0) return;
    const seatsById = new Map(seats.map((seat) => [seat.seatId, seat]));
    const availableIds = new Set(seats.filter((seat) => {
      if (seat.status !== 'available' || !hasValidSeatPrice(seat)) return false;
      if (!seat.couplePairId) return true;
      const partner = seatsById.get(seat.couplePairId);
      return Boolean(partner?.status === 'available'
        && hasValidSeatPrice(partner)
        && partner.couplePairId === seat.seatId);
    }).map((seat) => seat.seatId));
    const validSelection = state.selectedSeatIds.filter((seatId) => availableIds.has(seatId));
    if (validSelection.length !== state.selectedSeatIds.length) {
      dispatch({ type: 'toggle-seat', selectedSeatIds: validSelection });
      dispatch({ type: 'message', message: 'Một số ghế đã đổi trạng thái và được bỏ khỏi lựa chọn.' });
    }
  }, [seats, state.selectedSeatIds, state.step]);
  const toggleSeat = (seat) => {
    const next = new Set(state.selectedSeatIds);
    const partner = seat.couplePairId ? seats.find((item) => item.seatId === seat.couplePairId) : null;
    const reciprocalPair = partner && partner.couplePairId === seat.seatId;
    const removing = next.has(seat.seatId);
    if (removing) {
      next.delete(seat.seatId);
      if (partner) next.delete(partner.seatId);
    } else {
      next.add(seat.seatId);
      if (reciprocalPair && partner.status === 'available' && hasValidSeatPrice(partner)) next.add(partner.seatId);
      else if (seat.couplePairId) {
        dispatch({ type: 'message', message: 'Ghế đôi phải được chọn cùng ghế liên kết còn trống.' });
        return;
      }
    }
    bookingIdempotencyKey.current = null;
    dispatch({ type: 'toggle-seat', selectedSeatIds: [...next] });
  };
  const changeCombo = (productId, quantity) => {
    bookingIdempotencyKey.current = null;
    dispatch({ type: 'set-combo', productId, quantity });
  };
  const checkoutActions = (guestInfo) => holdMutation.mutate(guestInfo);

  if (!showtimeId) return <EmptyState title="Chưa chọn suất chiếu" description="Hãy mở một phim và chọn suất chiếu để bắt đầu đặt vé." action={<Button asChild><Link to="/movies">Xem phim</Link></Button>} />;
  if (state.step === 'result') return <PaymentResultPage booking={state.booking} payment={state.payment} />;

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-1 sm:px-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">Booking & checkout</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Đặt vé xem phim</h1>
          <p className="mt-1 text-sm text-slate-500">Sơ đồ ghế tự cập nhật mỗi 15 giây.</p>
        </div>
        <ol className="flex items-center gap-2 text-xs font-semibold" aria-label="Tiến trình đặt vé">
          {['Ghế', 'Checkout', 'Thanh toán'].map((label, index) => {
            const active = ['seats', 'checkout', 'payment'].indexOf(state.step);
            return <li key={label} className={`flex items-center gap-2 ${index <= active ? 'text-blue-700' : 'text-slate-400'}`}><span className={`grid h-6 w-6 place-items-center rounded-full ${index <= active ? 'bg-blue-100' : 'bg-slate-100'}`}>{index + 1}</span>{label}{index < 2 && <span className="text-slate-300">›</span>}</li>;
          })}
        </ol>
      </div>
      {state.message && <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{state.message}</div>}
      {state.step === 'seats' && (
        seatsQuery.isLoading ? <LoadingState message="Đang tải trạng thái ghế..." />
          : seatsQuery.isError ? <ErrorState message={seatsQuery.error.message} onRetry={seatsQuery.refetch} />
            : <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <SeatStep seats={seats} selectedSeatIds={state.selectedSeatIds} onToggle={toggleSeat} onContinue={() => dispatch({ type: 'checkout' })} />
            </div>
      )}
      {state.step === 'checkout' && (
        productsQuery.isLoading ? <LoadingState message="Đang tải combo..." />
          : productsQuery.isError ? <ErrorState message={productsQuery.error.message} onRetry={productsQuery.refetch} />
            : <CheckoutStep
              products={productsQuery.data || []}
              selected={selected}
              combos={state.combos}
              customer={customer}
              holdMutation={holdMutation}
              onBack={() => dispatch({ type: 'back-to-seats' })}
              onSubmit={checkoutActions}
              onQuantityChange={changeCombo}
            />
      )}
      {state.step === 'payment' && (
        <PaymentStep
          holdSeconds={state.holdSeconds}
          booking={state.booking}
          mutation={paymentMutation}
          customerToken={customerToken}
          restoringSession={restoring}
          onPay={(outcome) => {
            const booking = { ...state.booking, paymentAttempted: true, paymentOutcome: outcome };
            try {
              window.sessionStorage.setItem(`${STORAGE_PREFIX}${showtimeId}`, JSON.stringify({ booking }));
            } catch {
              // Payment retries remain available for the current page lifetime.
            }
            dispatch({ type: 'payment-attempt', outcome });
            paymentMutation.mutate(outcome);
          }}
        />
      )}
    </section>
  );
}

export function BookingHistoryPage() {
  const { token, user } = useAuth();
  const historyQuery = useQuery({
    queryKey: ['booking-history', user?.id],
    queryFn: () => getCustomerBookings(token),
    enabled: user?.role === 'customer' && Boolean(token),
  });

  if (!user) return <EmptyState title="Đăng nhập để xem lịch sử" description="Lịch sử đặt vé được bảo vệ theo tài khoản Customer." action={<Link to="/login" className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Đăng nhập</Link>} />;
  if (user.role !== 'customer') return <EmptyState title="Chỉ dành cho Customer" description="Lịch sử đặt vé cá nhân chỉ áp dụng cho tài khoản khách hàng." />;
  if (historyQuery.isLoading) return <LoadingState message="Đang tải lịch sử đặt vé..." />;
  if (historyQuery.isError) return <ErrorState message={historyQuery.error.message} onRetry={historyQuery.refetch} />;
  if (!historyQuery.data?.length) return <EmptyState title="Bạn chưa có đơn đặt vé" description="Các đơn đã đặt bằng tài khoản này sẽ xuất hiện tại đây." action={<Link to="/movies" className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Đặt vé ngay</Link>} />;
  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold">Lịch sử đặt vé</h1><p className="mt-1 text-sm text-slate-500">Theo dõi trạng thái và thông tin suất chiếu của bạn.</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        {historyQuery.data.map((booking) => (
          <Card key={booking.bookingId}>
            <CardContent className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="font-bold text-slate-900">{booking.movieTitle}</h2><p className="text-xs text-slate-500">{booking.cinemaName} · {booking.roomName}</p></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${booking.status === 'confirmed' ? 'bg-emerald-100 text-emerald-800' : booking.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{booking.status}</span>
              </div>
              <p className="text-sm text-slate-600">{new Date(booking.startsAt).toLocaleString('vi-VN')}</p>
              <p className="text-sm">Ghế: <strong>{booking.seats.join(', ') || '—'}</strong></p>
              <div className="flex items-end justify-between border-t border-slate-100 pt-3">
                <div><p className="text-xs text-slate-500">Mã đơn</p><p className="font-mono text-xs">{booking.referenceCode}</p></div>
                <strong className="text-blue-700">{formatVnd(booking.totalAmountVnd)}</strong>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
