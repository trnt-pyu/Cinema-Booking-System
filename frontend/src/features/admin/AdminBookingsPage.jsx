import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { useAuth } from '../auth/AuthProvider.jsx';
import { allCinemas } from '../cinema/cinema.api.js';
import { getAdminBookings } from './admin.api.js';
import { formatVnd, formatVietnamDateTime } from '../../lib/format.js';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingState } from '@/components/common/LoadingState.jsx';
import { ErrorState } from '@/components/common/ErrorState.jsx';
import { EmptyState } from '@/components/common/EmptyState.jsx';

const STATUS_META = {
  pending: { label: 'Chờ thanh toán', variant: 'outline', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  confirmed: { label: 'Đã xác nhận', variant: 'outline', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  cancelled: { label: 'Đã hủy', variant: 'destructive', className: '' },
  expired: { label: 'Hết hạn', variant: 'secondary', className: '' },
};

const PAYMENT_STATUS_LABELS = {
  initiated: 'Khởi tạo',
  pending: 'Đang xử lý',
  succeeded: 'Thành công',
  failed: 'Thất bại',
  refunded: 'Đã hoàn tiền',
};

const CONFIRMATION_STATUS_LABELS = {
  not_required: 'Không cần xác nhận',
  pending: 'Đang chờ xác nhận',
  processing: 'Đang đồng bộ',
  completed: 'Đã đồng bộ',
  confirmed: 'Đã đồng bộ',
  failed: 'Đồng bộ lỗi',
  refund_pending: 'Đang chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
};

export function AdminBookingsPage() {
  const { token, user } = useAuth() || {};
  const context = useOutletContext() || {};
  const currentRole = context.currentRole || user?.role || 'admin';

  const assignedCinemaIds = useMemo(() => {
    if (Array.isArray(context.assignedCinemaIds) && context.assignedCinemaIds.length > 0) {
      return context.assignedCinemaIds;
    }
    if (Array.isArray(user?.cinemaIds) && user.cinemaIds.length > 0) {
      return user.cinemaIds;
    }
    const single = context.assignedCinemaId || user?.cinemaId || '';
    return single ? [single] : [];
  }, [context.assignedCinemaIds, context.assignedCinemaId, user?.cinemaIds, user?.cinemaId]);

  const isManager = currentRole === 'manager';
  const managerMissingScope = isManager && assignedCinemaIds.length === 0;

  const userIdentityKey = user?.id || user?.userId || '';
  const assignedCinemaScopeKey = assignedCinemaIds.join(',');
  const identityScopeKey = `${userIdentityKey}|${currentRole}|${assignedCinemaScopeKey}`;

  const [status, setStatus] = useState('');
  const [localCinema, setLocalCinema] = useState('');
  const sharedScope = isManager && context.selectCinema;
  const selectedCinemaId = sharedScope ? context.assignedCinemaId || '' : localCinema;
  const setSelectedCinemaId = id => sharedScope ? context.selectCinema(id || 'all') : setLocalCinema(id);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOption, setSortOption] = useState('createdAt:desc');
  const pageScope = `${identityScopeKey}|${selectedCinemaId}`;
  const [paginationState, setPaginationState] = useState({ scope: pageScope, page: 1 });
  const page = paginationState.scope === pageScope ? paginationState.page : 1;
  const setPage = next => setPaginationState(previous => ({
    scope: pageScope,
    page: typeof next === 'function' ? next(previous.scope === pageScope ? previous.page : 1) : next,
  }));
  const [selectedBookingState, setSelectedBookingState] = useState({
    scopeKey: '',
    booking: null,
  });

  const selectedBooking = selectedBookingState.scopeKey === pageScope
    ? selectedBookingState.booking
    : null;

  const setSelectedBooking = (booking) => {
    setSelectedBookingState({
      scopeKey: pageScope,
      booking: booking || null,
    });
  };

  useEffect(() => {
    setSelectedBookingState({ scopeKey: pageScope, booking: null });
    setPaginationState({ scope: pageScope, page: 1 });
  }, [pageScope]);

  const effectiveCinemaId = isManager && selectedCinemaId && !assignedCinemaIds.includes(selectedCinemaId)
    ? ''
    : selectedCinemaId;

  const datesValid = !fromDate || !toDate || fromDate <= toDate;

  const { data: cinemas = [] } = useQuery({
    queryKey: ['cinemas-all'],
    queryFn: allCinemas,
    enabled: !managerMissingScope,
    staleTime: 5 * 60 * 1000,
  });

  const allowedCinemas = useMemo(() => {
    if (!isManager) return cinemas;
    return assignedCinemaIds.map((id) => ({
      id,
      name: cinemas.find((c) => c.id === id)?.name || id,
    }));
  }, [isManager, cinemas, assignedCinemaIds]);

  const [sortBy, sortOrder] = sortOption.split(':');
  const hasActiveFilters = Boolean(
    searchQuery || status || effectiveCinemaId || fromDate || toDate || sortOption !== 'createdAt:desc',
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatus('');
    setSelectedCinemaId('');
    setFromDate('');
    setToDate('');
    setSortOption('createdAt:desc');
    setPage(1);
  };

  const {
    data: response,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'admin-bookings',
      userIdentityKey,
      currentRole,
      assignedCinemaScopeKey,
      status,
      effectiveCinemaId,
      fromDate,
      toDate,
      searchQuery,
      sortOption,
      page,
    ],
    enabled: datesValid && !managerMissingScope,
    queryFn: () =>
      getAdminBookings(
        {
          status: status || undefined,
          cinemaId: effectiveCinemaId || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          query: searchQuery || undefined,
          ...(sortOption !== 'createdAt:desc' ? { sortBy, sortOrder } : {}),
          page,
          limit: 20,
        },
        token,
      ),
  });

  if (managerMissingScope) {
    return (
      <EmptyState
        title="Chưa có phạm vi quản lý"
        description="Tài khoản quản lý chưa được phân công cụm rạp để xem danh sách đặt vé."
      />
    );
  }

  const bookings = response?.data || [];
  const pagination = response?.pagination || { page: 1, limit: 20, total: bookings.length, totalPages: 0 };
  const summary = response?.summary;

  return (
    <div className="space-y-6" data-testid="admin-bookings-page">
      {!datesValid && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
          Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-blue-50 text-blue-600 text-lg">🎟️</span>
            <h2 className="text-xl font-bold text-slate-900">Quản Lý Đơn Đặt Vé</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Theo dõi đơn đặt vé, chi tiết ghế ngồi, combo và doanh thu xác nhận theo phạm vi quyền.
          </p>
        </div>

        {isManager && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
            🔒 Phạm vi Manager: Chỉ xem đơn thuộc cụm rạp được phân công
          </div>
        )}
      </div>

      {datesValid && summary && !isError && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Tổng đơn đặt vé</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{summary.totalBookings}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Doanh thu đã xác nhận</div>
          <div className="text-2xl font-black text-blue-700 mt-1">
            {formatVnd(summary.confirmedRevenueVnd || 0)}
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Đã xác nhận</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">
            {summary.byStatus?.confirmed ?? 0}
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Chờ / Hủy / Hết hạn</div>
          <div className="text-sm font-bold text-slate-700 mt-2">
            {summary.byStatus?.pending ?? 0} chờ · {summary.byStatus?.cancelled ?? 0} hủy · {summary.byStatus?.expired ?? 0} hết hạn
          </div>
        </div>
      </div>

      )}
      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="booking-filter-query" className="block font-semibold text-slate-700 mb-1">
              Mã đặt vé
            </label>
            <input
              id="booking-filter-query"
              type="text"
              maxLength={80}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="BK-..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label htmlFor="booking-filter-status" className="block font-semibold text-slate-700 mb-1">
              Trạng thái
            </label>
            <select
              id="booking-filter-status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="pending">Chờ thanh toán</option>
              <option value="confirmed">Đã xác nhận</option>
              <option value="cancelled">Đã hủy</option>
              <option value="expired">Hết hạn</option>
            </select>
          </div>

          <div>
            <label htmlFor="booking-filter-cinema" className="block font-semibold text-slate-700 mb-1">
              Cụm rạp
            </label>
            <select
              id="booking-filter-cinema"
              value={effectiveCinemaId}
              onChange={(e) => {
                setSelectedCinemaId(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              <option value="">{isManager ? 'Tất cả rạp được phân công' : 'Toàn bộ cụm rạp'}</option>
              {allowedCinemas.map((cinema) => (
                <option key={cinema.id} value={cinema.id}>
                  {cinema.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="booking-filter-from-date" className="block font-semibold text-slate-700 mb-1">
              Từ ngày
            </label>
            <input
              id="booking-filter-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label htmlFor="booking-filter-to-date" className="block font-semibold text-slate-700 mb-1">
              Đến ngày
            </label>
            <input
              id="booking-filter-to-date"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label htmlFor="booking-filter-sort" className="block font-semibold text-slate-700 mb-1">
              Sắp xếp
            </label>
            <select
              id="booking-filter-sort"
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              <option value="createdAt:desc">Mới tạo nhất</option>
              <option value="createdAt:asc">Cũ nhất trước</option>
              <option value="startsAt:asc">Suất chiếu gần nhất</option>
              <option value="startsAt:desc">Suất chiếu xa nhất</option>
              <option value="totalAmountVnd:desc">Tổng tiền cao → thấp</option>
              <option value="totalAmountVnd:asc">Tổng tiền thấp → cao</option>
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline"
            >
              Xóa bộ lọc
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      {!datesValid ? null : isLoading ? (
        <LoadingState message="Đang tải danh sách đơn đặt vé..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải danh sách đơn đặt vé"
          message={error?.message || 'Vui lòng thử lại sau.'}
          onRetry={() => refetch()}
        />
      ) : bookings.length === 0 ? (
        <EmptyState
          title="Không có booking phù hợp"
          description="Không tìm thấy đơn đặt vé nào khớp với bộ lọc hiện tại."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Mã đặt vé</th>
                  <th className="py-3 px-4">Phim & Suất chiếu</th>
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-4">Số ghế</th>
                  <th className="py-3 px-4">Tổng tiền</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {bookings.map((booking) => {
                  const meta = STATUS_META[booking.status] || { label: booking.status, variant: 'secondary', className: '' };
                  return (
                    <tr key={booking.bookingId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{booking.referenceCode}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatVietnamDateTime(booking.createdAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{booking.showtime?.movieTitle}</div>
                        <div className="text-[11px] text-slate-500">
                          {booking.showtime?.cinemaName} · {booking.showtime?.roomName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatVietnamDateTime(booking.showtime?.startsAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {booking.customer?.displayName || (booking.customer?.type === 'guest' ? 'Khách vãng lai' : 'Thành viên')}
                        </div>
                        {booking.customer?.emailMasked && (
                          <div className="text-[11px] text-slate-500">{booking.customer.emailMasked}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{booking.seatCount ?? booking.seats?.length ?? 0} ghế</td>
                      <td className="py-3 px-4 font-bold text-blue-700 whitespace-nowrap">
                        {formatVnd(booking.totalAmountVnd || 0)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={meta.variant} className={meta.className}>{meta.label}</Badge>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedBooking(booking)}
                        >
                          Chi tiết
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-xs">
              <span className="text-slate-600">
                Trang {pagination.page} / {pagination.totalPages} ({pagination.total} đơn)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Trang trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Read-only Booking Detail Modal */}
      <Dialog open={Boolean(selectedBooking)} onClose={() => setSelectedBooking(null)}>
        <DialogHeader>
          <DialogTitle>Chi tiết đơn đặt vé {selectedBooking?.referenceCode}</DialogTitle>
          <DialogDescription>
            Thông tin chỉ đọc về suất chiếu, ghế đã đặt và combo đi kèm.
          </DialogDescription>
        </DialogHeader>

        {selectedBooking && (
          <div className="space-y-4 text-xs text-slate-700">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div className="font-bold text-slate-900">{selectedBooking.showtime?.movieTitle}</div>
              <div>
                {selectedBooking.showtime?.cinemaName} · {selectedBooking.showtime?.roomName}
              </div>
              <div>Suất chiếu: {formatVietnamDateTime(selectedBooking.showtime?.startsAt)}</div>
              <div>
                Khách hàng: {selectedBooking.customer?.displayName || (selectedBooking.customer?.type === 'guest' ? 'Khách vãng lai' : 'Thành viên')}
                {selectedBooking.customer?.emailMasked ? ` (${selectedBooking.customer.emailMasked})` : ''}
              </div>
            </div>

            <div>
              <h4 className="font-bold text-slate-900 mb-1.5">Danh sách ghế</h4>
              {selectedBooking.seats?.length ? (
                <ul className="space-y-1">
                  {selectedBooking.seats.map((seat, idx) => (
                    <li key={seat.label || idx} className="flex justify-between border-b border-slate-100 pb-1">
                      <span>
                        Ghế {seat.label} ({seat.seatType})
                      </span>
                      <span className="font-semibold">{formatVnd(seat.unitPriceVnd || 0)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-500">Không có thông tin ghế.</p>
              )}
            </div>

            <div>
              <h4 className="font-bold text-slate-900 mb-1.5">Combo bắp nước</h4>
              {selectedBooking.items?.length ? (
                <ul className="space-y-1">
                  {selectedBooking.items.map((item, idx) => (
                    <li key={`${item.name}-${idx}`} className="flex justify-between border-b border-slate-100 pb-1">
                      <span>
                        {item.name} × {item.quantity}
                      </span>
                      <span className="font-semibold">
                        {formatVnd((item.unitPriceVnd || 0) * (item.quantity || 0))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-500">Không kèm combo.</p>
              )}
            </div>

            <div>
              <h4 className="font-bold text-slate-900 mb-1.5">Thanh toán &amp; Vé điện tử</h4>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600">Thanh toán:</span>
                  {selectedBooking.payment ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="border-slate-300 bg-white text-slate-800">
                        {PAYMENT_STATUS_LABELS[selectedBooking.payment.status] || selectedBooking.payment.status}
                      </Badge>
                      {selectedBooking.payment.confirmationStatus && (
                        <Badge variant="secondary">
                          {CONFIRMATION_STATUS_LABELS[selectedBooking.payment.confirmationStatus] || selectedBooking.payment.confirmationStatus}
                        </Badge>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-500">Chưa có giao dịch</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600">Vé đã phát hành:</span>
                  {selectedBooking.tickets ? (
                    <span className="font-medium text-slate-900">
                      {selectedBooking.tickets.count ?? 0} vé (
                      {selectedBooking.tickets.byStatus?.valid ?? 0} hợp lệ ·{' '}
                      {selectedBooking.tickets.byStatus?.used ?? 0} đã dùng ·{' '}
                      {selectedBooking.tickets.byStatus?.cancelled ?? 0} đã hủy)
                    </span>
                  ) : (
                    <span className="text-slate-500">Chưa phát hành</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
              <span>Tổng cộng</span>
              <span className="text-blue-700">{formatVnd(selectedBooking.totalAmountVnd || 0)}</span>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setSelectedBooking(null)}>
            Đóng
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
