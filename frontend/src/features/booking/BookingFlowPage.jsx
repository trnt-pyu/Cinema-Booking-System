import { useEffect, useReducer, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { ScreeningSummary } from './ScreeningSummary.jsx';
import { guestSchema } from './booking.schemas.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, Clock, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { ErrorState } from '../../components/common/ErrorState.jsx';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { Button } from '../../components/ui/button.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.jsx';
import { Input } from '../../components/ui/input.jsx';
import { formatVnd } from '../../lib/format.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { PaymentResultPage } from '../payment/PaymentResultPage.jsx';
import { createBooking, getProducts, getShowtimeSeats, processPayment } from './checkout.api.js';
import { reconcileSelectedSeatIds, SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';
import {
  bookingFlowReducer as reducer,
  createIdempotencyKey,
  initialBookingFlowState as initialState,
} from './booking-flow.reducer.js';

const STORAGE_PREFIX = 'cinema-booking-draft:';

function removeDraft(showtimeId) {
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${showtimeId}`);
  } catch {
    // The flow remains usable if storage is blocked by the browser.
  }
}

function persistCustomerSeatDraft(showtimeId, customerUserId, selectedSeatIds, combos, idempotencyKey) {
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${showtimeId}`, JSON.stringify({
      customerUserId,
      selectedSeatIds,
      combos,
      bookingIdempotencyKey: idempotencyKey,
    }));
  } catch {
    // Checkout remains available if browser storage is blocked.
  }
}

function persistCustomerBookingDraft(showtimeId, booking) {
  if (!booking.customerUserId) {
    removeDraft(showtimeId);
    return;
  }
  const safeBooking = { ...booking };
  delete safeBooking.guestCheckoutToken;
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${showtimeId}`, JSON.stringify({ booking: safeBooking }));
  } catch {
    // The active payment step still works for this page lifetime.
  }
}

function getInitialState(showtimeId, preselectedSeatIds = []) {
  if (!showtimeId || typeof window === 'undefined') return initialState;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(`${STORAGE_PREFIX}${showtimeId}`) || 'null');
    if (!saved) return { ...initialState, selectedSeatIds: preselectedSeatIds };
    if (saved.booking) {
      if (!saved.booking.customerUserId || saved.booking.guestCheckoutToken) {
        removeDraft(showtimeId);
        return {
          ...initialState,
          message: 'Phiên thanh toán Guest không thể khôi phục sau khi tải lại. Lượt giữ ghế sẽ tự hết hạn.',
        };
      }
      if (!saved.booking.holdExpiresAt) {
        removeDraft(showtimeId);
        return { ...initialState, message: 'Không thể khôi phục phiên thanh toán cũ. Vui lòng chọn và giữ ghế lại.' };
      }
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
        message: 'Đã khôi phục phiên thanh toán cục bộ. Vui lòng xác minh tài khoản Customer trước khi tiếp tục.',
      };
    }
    if (saved.holdExpiresAt) {
      removeDraft(showtimeId);
      return {
        ...initialState,
        message: 'Không thể khôi phục phiên thanh toán cũ. Vui lòng chọn và giữ ghế lại.',
      };
    }
    return {
      ...initialState,
      selectedSeatIds: preselectedSeatIds.length > 0 && !saved.bookingIdempotencyKey
        ? preselectedSeatIds
        : Array.isArray(saved.selectedSeatIds) ? saved.selectedSeatIds : preselectedSeatIds,
      combos: saved.combos && typeof saved.combos === 'object' ? saved.combos : {},
      draftOwnerUserId: saved.customerUserId || null,
      bookingIdempotencyKey: saved.customerUserId ? saved.bookingIdempotencyKey || null : null,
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

function SeatStep({ seats, selectedSeatIds, onSelectionChange, onContinue }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-5">
        {seats.length === 0
          ? <EmptyState title="Suất chiếu chưa có sơ đồ ghế" description="Vui lòng chọn một suất chiếu khác." />
          : <SeatMap seats={seats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />}
        {seats.length > 0 && <SeatMapLegend />}
      </div>
      <div className="space-y-4">
        <SelectedSeatsSummary seats={seats} selectedSeatIds={selectedSeatIds} />
        <Button
          type="button"
          className="w-full"
          disabled={selectedSeatIds.length === 0}
          onClick={onContinue}
        >
          Chọn combo & thông tin
        </Button>
      </div>
    </div>
  );
}

// Only augment the original demo products. An operator-supplied photo takes precedence.
const drinkPhoto = '/combos/7234380.jpg';
const demoPhotos = new Map([
  ['ffffffff-ffff-4fff-8fff-fffffffffff1', ['/combos/8261565.jpg', drinkPhoto]],
  ['ffffffff-ffff-4fff-8fff-fffffffffff2', ['/combos/7234394.jpg', '/combos/8261565.jpg', drinkPhoto]],
  ['e2e682ab-3531-5fa5-bfa2-e83d4b6f107b', ['/combos/1230988.jpg', '/combos/1230988.jpg', drinkPhoto]],
  ['188d4920-f16e-5e2c-a77d-f5adec43a635', ['/combos/7676087.jpg', '/combos/7676087.jpg', drinkPhoto]],
  ['64d2518a-6842-56cc-bb27-e6032007d533', ['/combos/6176530.jpg', '/combos/33573170.jpg', '/combos/1230988.jpg']],
  ['b6ea362a-4db2-5c49-bd11-3f2d750c715e', ['/combos/13305000.jpg', '/combos/13305000.jpg', drinkPhoto]],
]);

export function ComboPhoto({ product }) {
  const [failed, setFailed] = useState(null);
  const [original, primary, detail] = demoPhotos.get(product.productId) ?? [];
  const useComponents = original && original === product.imageUrl;
  const src = useComponents ? primary : product.imageUrl;
  const secondary = useComponents && failed !== detail ? detail : null;
  const showPhoto = src && failed !== src;
  return (
    <figure className="min-w-0 self-start">
      <div className="relative grid size-[66px] place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 sm:size-20">
        {showPhoto ? (
          <>
            <img src={src} alt={product.name} width="80" height="80" loading="lazy" decoding="async"
              onError={() => setFailed(src)} className="absolute inset-0 size-full object-cover object-[50%_70%]" />
            {secondary && (
              <img src={secondary} alt="" width="36" height="44" loading="lazy" decoding="async"
                onError={() => setFailed(secondary)}
                className={`absolute bottom-0 right-0 h-[58%] w-[46%] rounded-tl-xl border-l-2 border-t-2 border-white object-cover ${secondary === drinkPhoto ? 'object-[92%_86%]' : 'object-center'}`} />
            )}
          </>
        ) : <ShoppingBasket className="size-6 text-slate-500" aria-hidden="true" />}
      </div>
      {showPhoto && <figcaption className="mt-1 text-center text-[11px] leading-tight text-slate-600">Hình minh họa</figcaption>}
    </figure>
  );
}

function CheckoutStep({ products, selected, combos, customer, holdMutation, onBack, onSubmit, onQuantityChange, onGuestChange }) {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(guestSchema),
    defaultValues: { fullName: '', email: '', phone: '' },
  });
  const seatTotal = selected.reduce((sum, seat) => sum + Number(seat.amountVnd || 0), 0);
  const comboTotal = products.reduce((sum, product) => sum + product.priceVnd * (combos[product.productId] || 0), 0);
  const submit = customer ? onSubmit : handleSubmit((guestInfo) => onSubmit(guestInfo));

  return (
    <form
      onSubmit={customer ? (event) => { event.preventDefault(); onSubmit(); } : submit}
      onChange={(event) => {
        if (!customer && ['fullName', 'email', 'phone'].includes(event.target.name)) onGuestChange();
      }}
      className="grid min-w-0 content-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start"
      noValidate
    >
      <Card className="min-w-0">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShoppingBasket className="h-5 w-5 text-blue-600" />Bắp nước & combo</CardTitle></CardHeader>
        <CardContent className="divide-y divide-slate-200 px-4 sm:px-6">
          {products.length === 0 ? <p className="text-sm text-slate-500">Hiện không có sản phẩm kèm.</p> : products.map((product) => {
            const quantity = combos[product.productId] || 0;
            return (
              <div key={product.productId} className="grid grid-cols-[66px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[80px_minmax(0,1fr)_auto]">
                <ComboPhoto product={product} />
                <div className="min-w-0 space-y-1 wrap-anywhere">
                  <p className="text-sm font-bold leading-5 text-slate-900">{product.name}</p>
                  {product.description && <p className="text-xs leading-[1.125rem] text-slate-600">{product.description}</p>}
                  <p className="text-sm font-semibold tabular-nums text-blue-700">{formatVnd(product.priceVnd)}{quantity > 0 && <strong> × {quantity} = {formatVnd(product.priceVnd * quantity)}</strong>}</p>
                </div>
                <div className="col-start-2 flex items-center gap-2 sm:col-start-auto">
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
      <div className="min-w-0 space-y-5">
      {customer && (
        <Card>
          <CardHeader><CardTitle className="text-base">Thông tin nhận vé</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm wrap-anywhere">
            <p className="font-semibold">{customer.fullName || 'Khách hàng CineNova'}</p>
            <p>{customer.email}</p>
            {customer.phone && <p>{customer.phone}</p>}
            <Link to="/profile" className="text-blue-800 underline">Kiểm tra hồ sơ</Link>
          </CardContent>
        </Card>
      )}
      {!customer && (
        <Card>
          <CardHeader><CardTitle className="text-base">Thông tin khách hàng</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Input id="fullName" label="Họ và tên" error={errors.fullName?.message} {...register('fullName')} autoComplete="name" />
            </div>
            <div>
              <Input id="email" type="email" label="Email" error={errors.email?.message} {...register('email')} autoComplete="email" />
            </div>
            <div>
              <Input id="phone" type="tel" label="Số điện thoại" error={errors.phone?.message} {...register('phone')} autoComplete="tel" />
            </div>
          </CardContent>
        </Card>
      )}
      <Card className="border-blue-200">
        <CardContent className="space-y-3 p-6">
          <div className="flex justify-between text-sm"><span>Vé ({selected.length})</span><span>{formatVnd(seatTotal)}</span></div>
          <p className="text-sm text-slate-600">Ghế {selected.map((seat) => seat.rowLabel + seat.seatNumber).join(', ')}</p>
          <div className="flex justify-between text-sm"><span>Combo</span><span>{formatVnd(comboTotal)}</span></div>
          <div className="flex justify-between border-t border-slate-200 pt-3 text-lg font-bold"><span>Tổng cộng</span><span className="text-blue-700">{formatVnd(seatTotal + comboTotal)}</span></div>
          <p className="text-xs text-slate-500">Sau bước này, ghế được giữ trong 10 phút. Không cần đăng nhập cho khách.</p>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <Button type="button" variant="secondary" onClick={onBack}><ChevronLeft />Quay lại ghế</Button>
            <Button type="submit" disabled={holdMutation.isPending}>{holdMutation.isPending ? 'Đang giữ ghế...' : 'Giữ ghế & thanh toán'}</Button>
          </div>
        </CardContent>
      </Card>
      </div>
    </form>
  );
}

function PaymentStep({ holdSeconds, booking, mutation, onPay, customerToken, returnPath }) {
  const sessionRequired = !booking.guestCheckoutToken && !customerToken;
  const canCheckPendingPayment = booking.paymentAttempted
    && ['succeeded', 'failed'].includes(booking.paymentOutcome);

  return (
    <Card className="mx-auto w-full max-w-2xl">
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
          <p className="break-all font-mono font-bold">{booking.referenceCode}</p>
          {booking.selection && <p className="mt-3 text-sm">{booking.selection}</p>}
          <p className="mt-3 text-sm text-slate-500">Số tiền xác nhận</p>
          <p className="text-xl font-bold text-blue-700">{formatVnd(booking.totalAmountVnd)}</p>
        </div>
        {sessionRequired && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Phiên Customer không còn trong trình duyệt. <Link to="/login" state={{ from: returnPath }} className="font-semibold underline">Đăng nhập lại</Link> rồi mở lại suất chiếu này trước khi phiên giữ ghế kết thúc.
          </div>
        )}
        <p className="text-sm text-slate-600">Đây là cổng thanh toán mô phỏng, không phát sinh giao dịch tiền thật. Vé chỉ được phát hành sau khi hệ thống xác nhận thanh toán.</p>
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

function PaymentAuthorizationGate({ restoring, returnPath }) {
  if (restoring) {
    return <LoadingState message="Đang khôi phục phiên Customer..." />;
  }
  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>Xác minh tài khoản để tiếp tục thanh toán</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-600">
          Thông tin đơn được lưu tạm trong trình duyệt. Hãy đăng nhập bằng đúng tài khoản Customer trước khi xem hoặc tiếp tục giao dịch.
        </p>
        <Link
          to="/login"
          state={{ from: returnPath }}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
        >
          Đăng nhập để tiếp tục
        </Link>
      </CardContent>
    </Card>
  );
}

export function BookingFlowPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const showtimeId = params.get('showtimeId');
  const returnPath = `${location.pathname}${location.search}`;
  const { user, token, status } = useAuth();
  const customer = user?.role === 'customer' ? user : null;
  const customerToken = customer ? token : null;
  const queryClient = useQueryClient();
  const preselectedSeatIds = (params.get('seatIds') || '')
    .split(',')
    .filter((id) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id));
  const restored = useRef(getInitialState(showtimeId, preselectedSeatIds));
  const bookingIdempotencyKey = useRef(restored.current.bookingIdempotencyKey);
  const bookingRecoveryStarted = useRef(false);
  const previousCustomerId = useRef(customer?.id || null);
  const [state, dispatch] = useReducer(reducer, restored.current);
  useBookingTimer(state.booking, state.step === 'payment', dispatch, showtimeId);

  const seatsQuery = useQuery({
    queryKey: ['showtime-seats', showtimeId],
    queryFn: ({ signal }) => getShowtimeSeats(showtimeId, signal),
    enabled: Boolean(showtimeId)
      && (state.step === 'seats'
        || (state.step === 'checkout' && state.selectedSeatIds.length > 0)),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const productsQuery = useQuery({ queryKey: ['booking-products'], queryFn: getProducts, enabled: state.step === 'checkout' });

  useEffect(() => {
    const ownerUserId = state.booking?.customerUserId || state.draftOwnerUserId;
    const previousId = previousCustomerId.current;
    const currentId = customer?.id || null;
    previousCustomerId.current = currentId;
    if (
      ownerUserId
      && (
        (previousId && !currentId)
        || (currentId && currentId !== ownerUserId)
        || (previousId && currentId && previousId !== currentId)
      )
    ) {
      removeDraft(showtimeId);
      bookingIdempotencyKey.current = null;
      dispatch({ type: 'clear-session' });
    }
  }, [customer?.id, showtimeId, state.booking?.customerUserId, state.draftOwnerUserId]);

  useEffect(() => {
    if (
      state.draftOwnerUserId
      && !state.bookingIdempotencyKey
      && !state.booking
      && status !== 'restoring'
      && !customer
    ) {
      removeDraft(showtimeId);
      dispatch({ type: 'detach-stale-draft-owner' });
    }
  }, [customer, showtimeId, state.booking, state.bookingIdempotencyKey, state.draftOwnerUserId, status]);

  useEffect(() => {
    if (!showtimeId || state.booking) return;
    if (state.draftOwnerUserId && state.draftOwnerUserId !== customer?.id) return;
    const hasDraft = state.selectedSeatIds.length > 0
      || Object.values(state.combos).some((quantity) => quantity > 0);
    if (!hasDraft) {
      removeDraft(showtimeId);
      return;
    }
    if (customer) {
      persistCustomerSeatDraft(
        showtimeId,
        customer.id,
        state.selectedSeatIds,
        state.combos,
        bookingIdempotencyKey.current,
      );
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
  }, [customer, showtimeId, state.booking, state.draftOwnerUserId, state.selectedSeatIds, state.combos]);

  const holdMutation = useMutation({
    mutationFn: (guestInfo) => {
      const idempotencyKey = bookingIdempotencyKey.current || (bookingIdempotencyKey.current = createIdempotencyKey());
      if (customer) {
        persistCustomerSeatDraft(
          showtimeId,
          customer.id,
          state.selectedSeatIds,
          state.combos,
          idempotencyKey,
        );
      }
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
      const bookingWithPaymentKey = {
        ...booking,
        screening: seatsQuery.data?.screening,
        selection: [
          selected.map((seat) => seat.rowLabel + seat.seatNumber).join(', '),
          ...(productsQuery.data || []).filter((product) => state.combos[product.productId])
            .map((product) => product.name + ' × ' + state.combos[product.productId]),
        ].filter(Boolean).join(' · '),
        ...(customer ? { customerUserId: customer.id } : {}),
        paymentIdempotencyKey,
      };
      if (customer) persistCustomerBookingDraft(showtimeId, bookingWithPaymentKey);
      else removeDraft(showtimeId);
      dispatch({ type: 'booked', booking: bookingWithPaymentKey, paymentIdempotencyKey });
      queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
    },
    onError: (error) => {
      if (error.code === 'SEAT_ALREADY_HELD') {
        bookingIdempotencyKey.current = null;
        removeDraft(showtimeId);
        dispatch({ type: 'conflict', message: 'Một hoặc nhiều ghế vừa được người khác giữ. Sơ đồ đã được cập nhật, hãy chọn lại.' });
        queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
        return;
      }
      if (['BOOKING_HOLD_EXPIRED', 'BOOKING_NOT_PENDING', 'IDEMPOTENCY_CONFLICT'].includes(error.code)) {
        bookingIdempotencyKey.current = null;
        removeDraft(showtimeId);
        if (error.code === 'IDEMPOTENCY_CONFLICT') {
          dispatch({ type: 'terminal-request-error', message: error.message });
        } else {
          dispatch({ type: 'expired', force: true });
        }
        queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
        return;
      }
      dispatch({ type: 'message', message: error.message });
    },
  });

  useEffect(() => {
    if (
      bookingRecoveryStarted.current
      || !customer
      || !customerToken
      || !state.draftOwnerUserId
      || state.draftOwnerUserId !== customer.id
      || !state.bookingIdempotencyKey
      || state.booking
      || state.step !== 'seats'
      || state.selectedSeatIds.length === 0
    ) return;
    bookingRecoveryStarted.current = true;
    dispatch({ type: 'checkout' });
    holdMutation.mutate(undefined);
  }, [
    customer,
    customerToken,
    holdMutation,
    state.booking,
    state.bookingIdempotencyKey,
    state.draftOwnerUserId,
    state.selectedSeatIds.length,
    state.step,
  ]);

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
        || (confirmationComplete && ['succeeded', 'failed'].includes(payment.status));
      if (!terminal) {
        dispatch({ type: 'message', message: 'Thanh toán đã được ghi nhận. Booking đang chờ Core xác nhận; hãy thử lại bằng cùng giao dịch.' });
        return;
      }
      removeDraft(showtimeId);
      dispatch({ type: 'payment', payment });
    },
    onError: (error) => {
      if (['BOOKING_HOLD_EXPIRED', 'SEAT_HOLD_LOST', 'BOOKING_NOT_PENDING'].includes(error.code)) {
        removeDraft(showtimeId);
        dispatch({ type: 'expired', force: true });
        queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
        return;
      }
      dispatch({ type: 'message', message: error.message });
    },
  });

  const seats = seatsQuery.data?.seats || [];
  const selected = seats.filter((seat) => state.selectedSeatIds.includes(seat.seatId));
  useEffect(() => {
    if (state.step !== 'seats' || state.selectedSeatIds.length === 0 || seats.length === 0) return;
    const recoveringCustomerDraft = Boolean(
      state.bookingIdempotencyKey
      && state.draftOwnerUserId
      && (!customer || status === 'restoring' || customer.id === state.draftOwnerUserId),
    );
    if (recoveringCustomerDraft) return;
    const validSelection = reconcileSelectedSeatIds(seats, state.selectedSeatIds);
    if (validSelection.length !== state.selectedSeatIds.length) {
      dispatch({ type: 'toggle-seat', selectedSeatIds: validSelection });
      dispatch({ type: 'message', message: 'Một số ghế đã đổi trạng thái và được bỏ khỏi lựa chọn.' });
    }
  }, [customer, seats, state.bookingIdempotencyKey, state.draftOwnerUserId, state.selectedSeatIds, state.step, status]);
  const updateSelectedSeats = (selectedSeatIds) => {
    bookingIdempotencyKey.current = null;
    dispatch({ type: 'toggle-seat', selectedSeatIds });
  };
  const changeCombo = (productId, quantity) => {
    bookingIdempotencyKey.current = null;
    dispatch({ type: 'set-combo', productId, quantity });
  };
  const checkoutActions = (guestInfo) => holdMutation.mutate(guestInfo);
  const resetGuestRequestKey = () => {
    bookingIdempotencyKey.current = null;
    dispatch({ type: 'reset-idempotency' });
  };

  if (!showtimeId) return <EmptyState title="Chưa chọn suất chiếu" description="Hãy mở một phim và chọn suất chiếu để bắt đầu đặt vé." action={<Link to="/movies" className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Xem phim</Link>} />;
  const privateOwnerUserId = state.booking?.customerUserId
    || (state.bookingIdempotencyKey ? state.draftOwnerUserId : null);
  const paymentOwnerVerified = privateOwnerUserId
    && customer?.id === privateOwnerUserId
    && Boolean(customerToken);
  if (privateOwnerUserId && !paymentOwnerVerified) {
    return <PaymentAuthorizationGate restoring={status === 'restoring'} returnPath={returnPath} />;
  }
  if (state.step === 'result') return <PaymentResultPage booking={state.booking} payment={state.payment} />;

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-1 sm:px-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">CineNova</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Đặt vé xem phim</h1>
          <p className="mt-1 text-sm text-slate-500">Sơ đồ ghế tự cập nhật mỗi 30 giây khi tab đang mở.</p>
        </div>
        <ol className="flex items-center gap-2 text-xs font-semibold" aria-label="Tiến trình đặt vé">
          {['Ghế', 'Bắp nước', 'Thanh toán'].map((label, index) => {
            const active = ['seats', 'checkout', 'payment'].indexOf(state.step);
            return <li key={label} className={`flex items-center gap-2 ${index <= active ? 'text-blue-700' : 'text-slate-600'}`}><span className={`grid h-6 w-6 place-items-center rounded-full ${index <= active ? 'bg-blue-100' : 'bg-slate-100 text-slate-700'}`}>{index + 1}</span>{label}{index < 2 && <span className="text-slate-500" aria-hidden="true">›</span>}</li>;
          })}
        </ol>
      </div>
      <ScreeningSummary screening={seatsQuery.data?.screening ?? state.booking?.screening ?? location.state?.screening} showtimeId={showtimeId} />
      {state.message && <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{state.message}</div>}
      {state.step === 'seats' && (
        seatsQuery.isLoading ? <LoadingState message="Đang tải trạng thái ghế..." />
          : seatsQuery.isError ? <ErrorState message={seatsQuery.error.message} onRetry={seatsQuery.refetch} />
            : <SeatStep
              seats={seats}
              selectedSeatIds={state.selectedSeatIds}
              onSelectionChange={updateSelectedSeats}
              onContinue={() => dispatch({ type: 'checkout' })}
            />
      )}
      {state.step === 'checkout' && (
        seatsQuery.isPending && selected.length === 0 && state.selectedSeatIds.length > 0
          ? <LoadingState message="Đang khôi phục ghế đã chọn..." />
          : productsQuery.isLoading ? <LoadingState message="Đang tải combo..." />
          : productsQuery.isError ? <ErrorState message={productsQuery.error.message} onRetry={productsQuery.refetch} />
            : <CheckoutStep
              products={productsQuery.data || []}
              selected={selected}
              combos={state.combos}
              customer={customer}
              holdMutation={holdMutation}
              onBack={() => {
                queryClient.invalidateQueries({ queryKey: ['showtime-seats', showtimeId] });
                dispatch({ type: 'back-to-seats' });
              }}
              onSubmit={checkoutActions}
              onQuantityChange={changeCombo}
              onGuestChange={resetGuestRequestKey}
            />
      )}
      {state.step === 'payment' && (
        <PaymentStep
          holdSeconds={state.holdSeconds}
          booking={state.booking}
          mutation={paymentMutation}
          customerToken={customerToken}
          returnPath={returnPath}
          onPay={(outcome) => {
            const booking = { ...state.booking, paymentAttempted: true, paymentOutcome: outcome };
            if (booking.customerUserId) persistCustomerBookingDraft(showtimeId, booking);
            else removeDraft(showtimeId);
            dispatch({ type: 'payment-attempt', outcome });
            paymentMutation.mutate(outcome);
          }}
        />
      )}
    </section>
  );
}

export function BookingCheckoutRoute() {
  const [params] = useSearchParams();
  return <BookingFlowPage key={params.get('showtimeId') || 'no-showtime'} />;
}
