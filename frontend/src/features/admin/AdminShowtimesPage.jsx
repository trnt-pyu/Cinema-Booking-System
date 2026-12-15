import { createShowtimeSchema, priceItemSchema } from './admin.schemas.js';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { getMovies, getCinemas } from '../movies/movie.api.js';
import { getAdminShowtimes, createShowtime, updateShowtimeStatus, getRooms } from './admin.api.js';
import {
  formatVnd,
  formatVietnamDateTime,
  defaultVietnamDateTimeLocal,
  vietnamLocalInputToIso,
} from '../../lib/format.js';
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function AdminShowtimesPage() {
  const queryClient = useQueryClient();
  const context = useOutletContext() || {};
  const currentRole = context.currentRole || 'admin';
  const assignedCinemaId = context.assignedCinemaId || '';
  const isManager = currentRole === 'manager';

  const [selectedCinemaId, setSelectedCinemaId] = useState('');
  const effectiveCinemaId = isManager ? assignedCinemaId : selectedCinemaId;
  const [selectedMovieId, setSelectedMovieId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [overlapError, setOverlapError] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Queries
  const { data: movies = [] } = useQuery({
    queryKey: ['admin-movies-all'],
    queryFn: async () => {
      const res = await getMovies({ limit: 50 });
      return res?.data || [];
    },
  });

  const { data: cinemas = [] } = useQuery({
    queryKey: ['cinemas'],
    queryFn: getCinemas,
  });

  const { data: showtimes = [], isLoading, isError: showtimesFailed, error: showtimesError, refetch: refetchShowtimes } = useQuery({
    queryKey: ['admin-showtimes', effectiveCinemaId, selectedMovieId, statusFilter],
    queryFn: () =>
      getAdminShowtimes({
        cinemaId: effectiveCinemaId || undefined,
        movieId: selectedMovieId || undefined,
        status: statusFilter || undefined,
      }),
    enabled: !isManager || Boolean(assignedCinemaId),
  });

  const scopedCinemas = isManager
    ? (assignedCinemaId ? cinemas.filter((c) => c.id === assignedCinemaId) : [])
    : cinemas;
  const managerMissingScope = isManager && !assignedCinemaId;

  // Form State (luôn tính và gửi theo múi giờ rạp Asia/Ho_Chi_Minh UTC+7)
  const defaultStartsAt = () => defaultVietnamDateTimeLocal(2);

  const [formCinemaId, setFormCinemaId] = useState('');
  const [formRoomId, setFormRoomId] = useState('');
  const [formMovieId, setFormMovieId] = useState('');
  const [formStartsAt, setFormStartsAt] = useState(defaultStartsAt());
  const [formBufferMin, setFormBufferMin] = useState(15);
  const [formStandardPrice, setFormStandardPrice] = useState(90000);
  const [formVipPrice, setFormVipPrice] = useState(120000);
  const [formCouplePrice, setFormCouplePrice] = useState(220000);

  const { data: availableRooms = [] } = useQuery({
    queryKey: ['rooms', formCinemaId],
    queryFn: () => getRooms(formCinemaId),
    enabled: Boolean(formCinemaId),
  });

  // Mutations
  const createMutation = useMutation({
    mutationFn: (payload) => createShowtime(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-showtimes'] });
      queryClient.invalidateQueries({ queryKey: ['showtimes'] });
      setStatusFilter('draft');
      setIsModalOpen(false);
      setOverlapError(null);
      showToast('Đã tạo suất chiếu mới thành công!');
    },
    onError: (err) => {
      if (err.status === 409 || err.code === 'SHOWTIME_OVERLAP') {
        setOverlapError(err.message || 'Xung đột lịch chiếu: Phòng chiếu này đã có suất chiếu khác trong khung giờ đã chọn (+15 phút dọn dẹp). Vui lòng chọn khung giờ khác!');
      } else {
        setOverlapError(`Lỗi hệ thống: ${err.message}`);
      }
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, nextStatus }) => updateShowtimeStatus(id, nextStatus),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin-showtimes'] });
      queryClient.invalidateQueries({ queryKey: ['showtimes'] });
      showToast(`Đã chuyển trạng thái suất chiếu thành "${vars.nextStatus}"`);
    },
    onError: (err) => showToast(`Lỗi chuyển trạng thái: ${err.message}`, 'error'),
  });

  const handleOpenCreate = () => {
    setFormCinemaId(isManager ? (assignedCinemaId || '') : (cinemas[0]?.id || ''));
    setFormRoomId('');
    setFormMovieId(movies[0]?.id || '');
    setFormStartsAt(defaultStartsAt());
    setFormBufferMin(15);
    setFormStandardPrice(90000);
    setFormVipPrice(120000);
    setFormCouplePrice(220000);
    setOverlapError(null);
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    setOverlapError(null);

    const resolvedCinemaId = isManager ? (assignedCinemaId || '') : formCinemaId;
    const resolvedRoomId = formRoomId || availableRooms[0]?.id || '';
    const startsAtIso = vietnamLocalInputToIso(formStartsAt);
    const rawBuffer = String(formBufferMin).trim();
    const bufferVal = Number(rawBuffer);
    const rawPrices = [formStandardPrice, formVipPrice, formCouplePrice].map((v) => String(v).trim());
    const [stdVal, vipVal, cplVal] = rawPrices.map(Number);

    const errs = {};
    if (!formMovieId) errs.movieId = 'Vui lòng chọn phim chiếu';
    if (!resolvedCinemaId) errs.cinemaId = 'Vui lòng chọn cụm rạp';
    if (!resolvedRoomId) errs.roomId = 'Vui lòng chọn phòng chiếu khả dụng';
    if (!createShowtimeSchema.shape.startsAt.safeParse(startsAtIso).success) {
      errs.startsAt = 'Vui lòng nhập giờ bắt đầu chiếu hợp lệ';
    }
    if (rawBuffer === '' || !createShowtimeSchema.shape.cleaningBufferMinutes.safeParse(bufferVal).success) {
      errs.buffer = 'Thời gian dọn phòng phải từ 0 đến 120 phút';
    }
    if (rawPrices.some((s) => s === '' || !priceItemSchema.shape.amountVnd.safeParse(Number(s)).success)) {
      errs.prices = 'Giá vé tất cả các loại ghế phải là số nguyên lớn hơn hoặc bằng 0 VND';
    }

    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    createMutation.mutate({
      movieId: formMovieId,
      cinemaId: resolvedCinemaId,
      roomId: resolvedRoomId,
      startsAt: startsAtIso,
      cleaningBufferMinutes: bufferVal,
      prices: [
        { seatType: 'standard', amountVnd: stdVal },
        { seatType: 'vip', amountVnd: vipVal },
        { seatType: 'couple', amountVnd: cplVal },
      ],
    });
  };

  const renderStatusBadge = (status) => {
    const map = {
      draft: { label: 'Bản Nháp (draft)', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
      on_sale: { label: 'Đang Mở Bán (on_sale)', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
      started: { label: 'Đang Chiếu (started)', cls: 'bg-blue-100 text-blue-800 border-blue-300' },
      completed: { label: 'Hoàn Tất (completed)', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
    };
    const item = map[status] || { label: status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${item.cls}`}>
        {item.label}
      </span>
    );
  };

  const formatDateTime = (iso) => formatVietnamDateTime(iso);

  if (managerMissingScope) {
    return <p role="status">Tài khoản quản lý chưa được phân công cụm rạp.</p>;
  }

  return (
    <div className="space-y-6" data-testid="admin-showtimes-page">
      {showtimesFailed && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <span>Không tải được suất chiếu từ API: {showtimesError?.message || 'Lỗi không xác định'}</span>
          <button
            type="button"
            onClick={() => refetchShowtimes()}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition"
          >
            Thử lại
          </button>
        </div>
      )}
      {/* Toast Alert */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 animate-in fade-in ${toast.type === 'error'
            ? 'bg-rose-50 text-rose-800 border-rose-200'
            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
        >
          <span>{toast.type === 'error' ? '❌' : '✅'}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600 text-lg">🗓️</span>
            <h2 className="text-xl font-bold text-slate-900">Quản Lý Lịch Chiếu Suất</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Điều phối lịch chiếu phòng, kiểm tra chống trùng lịch (+15 phút dọn phòng) và bảng giá ghế.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 shadow-sm transition shrink-0"
        >
          <span>+ Tạo Suất Chiếu Mới</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <label htmlFor="showtime-filter-cinema" className="block font-semibold text-slate-600 mb-1">Cụm rạp</label>
          <select
            id="showtime-filter-cinema"
            value={effectiveCinemaId}
            onChange={(e) => setSelectedCinemaId(e.target.value)}
            disabled={isManager}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 disabled:bg-slate-100 disabled:cursor-not-allowed"
          >
            {isManager ? (
              assignedCinemaId ? (
                scopedCinemas.length > 0
                  ? scopedCinemas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
                  : <option value={assignedCinemaId}>{assignedCinemaId}</option>
              ) : (
                <option value="">Theo cụm rạp được phân công (JWT)</option>
              )
            ) : (
              <>
                <option value="">Tất cả các rạp</option>
                {cinemas.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </>
            )}
          </select>
        </div>

        <div>
          <label htmlFor="showtime-filter-movie" className="block font-semibold text-slate-600 mb-1">Bộ phim</label>
          <select
            id="showtime-filter-movie"
            value={selectedMovieId}
            onChange={(e) => setSelectedMovieId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          >
            <option value="">Tất cả các phim</option>
            {movies.map((m) => (
              <option key={m.id} value={m.id}>{m.title}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="showtime-filter-status" className="block font-semibold text-slate-600 mb-1">Trạng thái vận hành</label>
          <select
            id="showtime-filter-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="draft">Bản nháp (draft)</option>
            <option value="on_sale">Đang mở bán (on_sale)</option>
            <option value="started">Đang chiếu (started)</option>
            <option value="completed">Đã hoàn tất (completed)</option>
          </select>
        </div>
      </div>

      {/* Showtimes Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách suất chiếu...</div>
        ) : showtimes.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <p className="text-base font-semibold">Chưa có suất chiếu nào phù hợp bộ lọc</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Tên Phim</th>
                  <th className="py-3 px-4">Cụm Rạp & Phòng</th>
                  <th className="py-3 px-4">Khung Giờ Chiếu</th>
                  <th className="py-3 px-4">Bảng Giá Ghế</th>
                  <th className="py-3 px-4">Trạng Thái</th>
                  <th className="py-3 px-4 text-right">Chuyển Trạng Thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                {showtimes.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-bold text-slate-900 truncate">{st.movieTitle || 'Phim'}</div>
                      {st.movieArchived && <span className="text-xs font-medium text-slate-600">Phim đã lưu trữ</span>}
                      <div className="text-[11px] text-slate-600">ID: {st.id}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{st.cinemaName || 'CGV Cinema'}</div>
                      <div className="text-slate-600 text-[11px]">{st.roomName || 'Phòng 1'}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{formatDateTime(st.startsAt)}</div>
                      <div className="text-[11px] text-slate-600">đến {formatDateTime(st.endsAt)}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col gap-0.5 text-[11px]">
                        {st.prices?.map((p) => (
                          <span key={p.seatType || p.id} className="text-slate-600">
                            <strong className="capitalize">{p.seatType}</strong>: {formatVnd(p.amountVnd ?? p.amount_vnd)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {renderStatusBadge(st.status)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {st.status === 'draft' && st.movieArchived && <span className="text-slate-600">Không mở bán</span>}
                      {st.status === 'draft' && !st.movieArchived && (
                        <button
                          type="button"
                          onClick={() => statusMutation.mutate({ id: st.id, nextStatus: 'on_sale' })}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold border border-emerald-200 transition"
                        >
                          ▶ Mở Bán Vé
                        </button>
                      )}
                      {st.status === 'on_sale' && (
                        <button
                          type="button"
                          onClick={() => statusMutation.mutate({ id: st.id, nextStatus: 'started' })}
                          className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold border border-blue-200 transition"
                        >
                          🎬 Bắt Đầu Chiếu
                        </button>
                      )}
                      {st.status === 'started' && (
                        <button
                          type="button"
                          onClick={() => statusMutation.mutate({ id: st.id, nextStatus: 'completed' })}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold border border-slate-300 transition"
                        >
                          ✓ Hoàn Tất Suất
                        </button>
                      )}
                      {st.status === 'completed' && (
                        <span className="text-[11px] text-slate-600 font-medium italic">Đã kết thúc</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tạo Suất Chiếu Mới */}
      <Dialog
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        className="max-w-xl"
      >
        <DialogHeader className="pb-3 border-b border-slate-100 mb-4">
          <DialogTitle className="font-bold text-base text-slate-900">
            Tạo Lịch Chiếu Mới & Thiết Lập Bảng Giá
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Chọn phim, phòng chiếu, khung giờ (+15 phút dọn phòng) và thiết lập giá vé theo từng loại ghế.
          </DialogDescription>
        </DialogHeader>

        {/* Cảnh báo lỗi trùng lịch SHOWTIME_OVERLAP */}
        {overlapError && (
          <div
            role="alert"
            className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5 animate-in fade-in"
            data-testid="showtime-overlap-alert"
          >
            <span className="text-base text-rose-600 shrink-0" aria-hidden="true">⚠️</span>
            <div>
              <strong className="block font-bold">Xung đột lịch chiếu (409 SHOWTIME_OVERLAP):</strong>
              <p className="mt-0.5">{overlapError}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          <div>
            <label htmlFor="showtime-form-movie" className="block font-semibold text-slate-700 mb-1">
              Chọn Phim Chiếu <span className="text-rose-600">*</span>
            </label>
            <select
              id="showtime-form-movie"
              aria-invalid={Boolean(formErrors.movieId)}
              value={formMovieId}
              onChange={(e) => setFormMovieId(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
            >
              {movies.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.durationMinutes} phút · {m.format})
                </option>
              ))}
            </select>
            {formErrors.movieId && <p className="text-rose-600 text-[11px] mt-1">{formErrors.movieId}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="showtime-form-cinema" className="block font-semibold text-slate-700 mb-1">
                Cụm Rạp <span className="text-rose-600">*</span>
              </label>
              <select
                id="showtime-form-cinema"
                aria-invalid={Boolean(formErrors.cinemaId)}
                value={isManager ? (assignedCinemaId || '') : formCinemaId}
                onChange={(e) => {
                  setFormCinemaId(e.target.value);
                  setFormRoomId('');
                }}
                disabled={isManager}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                {scopedCinemas.length > 0 ? (
                  scopedCinemas.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))
                ) : (
                  <option value={assignedCinemaId || ''}>Theo cụm rạp được phân công (JWT)</option>
                )}
              </select>
              {formErrors.cinemaId && <p className="text-rose-600 text-[11px] mt-1">{formErrors.cinemaId}</p>}
            </div>

            <div>
              <label htmlFor="showtime-form-room" className="block font-semibold text-slate-700 mb-1">
                Phòng Chiếu <span className="text-rose-600">*</span>
              </label>
              <select
                id="showtime-form-room"
                aria-invalid={Boolean(formErrors.roomId)}
                value={formRoomId || availableRooms[0]?.id || ''}
                onChange={(e) => setFormRoomId(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              >
                {availableRooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} ({r.totalSeats || 48} ghế)</option>
                ))}
              </select>
              {formErrors.roomId && <p className="text-rose-600 text-[11px] mt-1">{formErrors.roomId}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="showtime-form-starts-at" className="block font-semibold text-slate-700 mb-1">
                Giờ bắt đầu chiếu (UTC+7) <span className="text-rose-600">*</span>
              </label>
              <input
                id="showtime-form-starts-at"
                type="datetime-local"
                aria-invalid={Boolean(formErrors.startsAt)}
                value={formStartsAt}
                onChange={(e) => setFormStartsAt(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {formErrors.startsAt && <p className="text-rose-600 text-[11px] mt-1">{formErrors.startsAt}</p>}
            </div>

            <div>
              <label htmlFor="showtime-form-buffer" className="block font-semibold text-slate-700 mb-1">
                Thời gian dọn phòng (phút)
              </label>
              <input
                id="showtime-form-buffer"
                type="number"
                min="10"
                max="60"
                aria-invalid={Boolean(formErrors.buffer)}
                value={formBufferMin}
                onChange={(e) => setFormBufferMin(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {formErrors.buffer ? (
                <p className="text-rose-600 text-[11px] mt-1">{formErrors.buffer}</p>
              ) : (
                <span className="text-[10px] text-slate-600 mt-0.5 block">Mặc định 15 phút đệm dọn dẹp</span>
              )}
            </div>
          </div>

          {/* Bảng giá ghế vé */}
          <fieldset className="pt-2 border-t border-slate-100">
            <legend className="block font-bold text-slate-800 mb-2">Bảng Giá Vé Theo Loại Ghế (VND):</legend>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="showtime-price-standard" className="text-[11px] font-semibold text-slate-600 block mb-1">Ghế Standard</label>
                <input
                  id="showtime-price-standard"
                  type="number"
                  min="0"
                  step="5000"
                  aria-invalid={Boolean(formErrors.prices)}
                  value={formStandardPrice}
                  onChange={(e) => setFormStandardPrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>
              <div>
                <label htmlFor="showtime-price-vip" className="text-[11px] font-semibold text-amber-700 block mb-1">Ghế VIP</label>
                <input
                  id="showtime-price-vip"
                  type="number"
                  min="0"
                  step="5000"
                  aria-invalid={Boolean(formErrors.prices)}
                  value={formVipPrice}
                  onChange={(e) => setFormVipPrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>
              <div>
                <label htmlFor="showtime-price-couple" className="text-[11px] font-semibold text-pink-700 block mb-1">Ghế Couple</label>
                <input
                  id="showtime-price-couple"
                  type="number"
                  min="0"
                  step="5000"
                  aria-invalid={Boolean(formErrors.prices)}
                  value={formCouplePrice}
                  onChange={(e) => setFormCouplePrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>
            </div>
            {formErrors.prices && <p className="text-rose-600 text-[11px] mt-1.5">{formErrors.prices}</p>}
          </fieldset>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || managerMissingScope}
              className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-xs transition disabled:opacity-50"
            >
              {createMutation.isPending ? 'Đang kiểm tra lịch...' : 'Lưu Suất Chiếu'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

