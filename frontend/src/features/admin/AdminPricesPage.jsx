import { priceItemSchema } from './admin.schemas.js';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { getAdminShowtimes, updateShowtimePrices } from './admin.api.js';
import { formatVnd, formatVietnamTime, formatVietnamDate } from '../../lib/format.js';
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function AdminPricesPage() {
  const queryClient = useQueryClient();
  const context = useOutletContext() || {};
  const currentRole = context.currentRole || 'admin';
  const assignedCinemaId = context.assignedCinemaId || '';
  const managerMissingScope = currentRole === 'manager' && !assignedCinemaId;
  const effectiveCinemaId = currentRole === 'manager' ? (assignedCinemaId || undefined) : undefined;
  const [editingShowtime, setEditingShowtime] = useState(null);
  const [standardPrice, setStandardPrice] = useState('90000');
  const [vipPrice, setVipPrice] = useState('120000');
  const [couplePrice, setCouplePrice] = useState('220000');
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  const { data: showtimes = [], isLoading, isError: pricesFailed, error: pricesError, refetch: refetchPrices } = useQuery({
    queryKey: ['admin-showtimes-prices', effectiveCinemaId],
    queryFn: () => getAdminShowtimes({ cinemaId: effectiveCinemaId }),
    enabled: !managerMissingScope,
  });

  const mutation = useMutation({
    mutationFn: ({ id, prices }) => updateShowtimePrices(id, prices),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-showtimes-prices'] });
      queryClient.invalidateQueries({ queryKey: ['admin-showtimes'] });
      setEditingShowtime(null);
      showToast('Cập nhật bảng giá vé suất chiếu thành công!');
    },
    onError: (err) => setErrorMsg(`Lỗi cập nhật: ${err.message}`),
  });

  const handleOpenEdit = (st) => {
    setEditingShowtime(st);
    setErrorMsg('');
    const std = st.prices?.find((p) => p.seatType === 'standard')?.amountVnd ?? 90000;
    const vip = st.prices?.find((p) => p.seatType === 'vip')?.amountVnd ?? 120000;
    const cpl = st.prices?.find((p) => p.seatType === 'couple')?.amountVnd ?? 220000;
    setStandardPrice(String(std));
    setVipPrice(String(vip));
    setCouplePrice(String(cpl));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const rawValues = [standardPrice, vipPrice, couplePrice].map((v) => String(v).trim());
    if (rawValues.some((s) => s === '' || !priceItemSchema.shape.amountVnd.safeParse(Number(s)).success)) {
      setErrorMsg('Giá vé tất cả các loại ghế phải là số nguyên lớn hơn hoặc bằng 0 VND');
      return;
    }
    const [stdVal, vipVal, cplVal] = rawValues.map(Number);
    if (vipVal < stdVal) {
      setErrorMsg('Giá ghế VIP phải lớn hơn hoặc bằng giá ghế thường (Standard)');
      return;
    }
    if (cplVal < vipVal) {
      setErrorMsg('Giá ghế Đôi (Couple) phải lớn hơn hoặc bằng giá ghế VIP');
      return;
    }

    mutation.mutate({
      id: editingShowtime.id,
      prices: [
        { seatType: 'standard', amountVnd: stdVal },
        { seatType: 'vip', amountVnd: vipVal },
        { seatType: 'couple', amountVnd: cplVal },
      ],
    });
  };

  if (managerMissingScope) {
    return <p role="status">Tài khoản quản lý chưa được phân công cụm rạp.</p>;
  }

  return (
    <div className="space-y-6" data-testid="admin-prices-page">
      {pricesFailed && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <span>Không tải được bảng giá từ API: {pricesError?.message || 'Lỗi không xác định'}</span>
          <button
            type="button"
            onClick={() => refetchPrices()}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition"
          >
            Thử lại
          </button>
        </div>
      )}
      {/* Toast Alert */}
      {toast && (
        <div className="fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold bg-emerald-50 text-emerald-800 border-emerald-200 flex items-center gap-2 animate-in fade-in">
          <span>✅</span>
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="p-2 rounded-lg bg-pink-50 text-pink-600 text-lg">🏷️</span>
          <h2 className="text-xl font-bold text-slate-900">Quản Lý Bảng Giá Vé Theo Loại Ghế</h2>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Theo dõi và tùy chỉnh giá vé từng suất chiếu cho 3 phân hạng: Ghế Thường (standard), Ghế VIP (vip), Ghế Đôi (couple).
        </p>
      </div>

      {/* Recommended Pricing Reference Matrix */}
      <div className="bg-gradient-to-r from-blue-50 via-indigo-50 to-purple-50 p-5 rounded-2xl border border-blue-100 shadow-xs">
        <h3 className="text-xs font-bold uppercase tracking-wider text-blue-900 mb-3 flex items-center gap-2">
          <span>💡</span> Ma Trận Giá Vé Tiêu Chuẩn Tham Khảo Hệ Thống
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-2xs">
            <div className="font-bold text-slate-900 mb-1">Định Dạng 2D Tiêu Chuẩn</div>
            <div className="space-y-1 text-slate-600">
              <div className="flex justify-between"><span>Ghế thường:</span> <strong>90.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế VIP:</span> <strong className="text-amber-700">120.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế Đôi:</span> <strong className="text-pink-700">220.000 ₫</strong></div>
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-indigo-200 shadow-2xs">
            <div className="font-bold text-slate-900 mb-1">Định Dạng 3D Digital</div>
            <div className="space-y-1 text-slate-600">
              <div className="flex justify-between"><span>Ghế thường:</span> <strong>110.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế VIP:</span> <strong className="text-amber-700">140.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế Đôi:</span> <strong className="text-pink-700">250.000 ₫</strong></div>
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-purple-200 shadow-2xs">
            <div className="font-bold text-slate-900 mb-1">Định Dạng IMAX Laser</div>
            <div className="space-y-1 text-slate-600">
              <div className="flex justify-between"><span>Ghế thường:</span> <strong>160.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế VIP:</span> <strong className="text-amber-700">190.000 ₫</strong></div>
              <div className="flex justify-between"><span>Ghế Đôi:</span> <strong className="text-pink-700">350.000 ₫</strong></div>
            </div>
          </div>
        </div>
      </div>

      {/* Showtimes Price Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải bảng giá vé...</div>
        ) : showtimes.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <p className="text-base font-semibold">Chưa có suất chiếu nào được tạo</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Tên Phim & Suất Chiếu</th>
                  <th className="py-3 px-4">Cụm Rạp & Phòng</th>
                  <th className="py-3 px-4">Ghế Thường (Standard)</th>
                  <th className="py-3 px-4">Ghế VIP</th>
                  <th className="py-3 px-4">Ghế Đôi (Couple)</th>
                  <th className="py-3 px-4 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                {showtimes.map((st) => {
                  const std = st.prices?.find((p) => p.seatType === 'standard')?.amountVnd ?? 90000;
                  const vip = st.prices?.find((p) => p.seatType === 'vip')?.amountVnd ?? 120000;
                  const cpl = st.prices?.find((p) => p.seatType === 'couple')?.amountVnd ?? 220000;

                  return (
                    <tr key={st.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-bold text-slate-900 truncate">{st.movieTitle || 'Phim'}</div>
                        <div className="text-[11px] text-slate-600">
                          {formatVietnamTime(st.startsAt)} · {formatVietnamDate(st.startsAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{st.cinemaName || 'CGV'}</div>
                        <div className="text-slate-500 text-[11px]">{st.roomName || 'Phòng 1'}</div>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-700">
                        {formatVnd(std)}
                      </td>
                      <td className="py-3 px-4 font-bold text-amber-700">
                        {formatVnd(vip)}
                      </td>
                      <td className="py-3 px-4 font-bold text-pink-700">
                        {formatVnd(cpl)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(st)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 text-blue-600 hover:bg-blue-50 font-semibold transition"
                        >
                          ✏️ Điều Chỉnh Giá
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Chỉnh Sửa Bảng Giá */}
      <Dialog
        open={Boolean(editingShowtime)}
        onClose={() => setEditingShowtime(null)}
        className="max-w-md"
      >
        <DialogHeader className="pb-3 border-b border-slate-100 mb-3">
          <DialogTitle className="font-bold text-base text-slate-900">
            Điều Chỉnh Bảng Giá Vé Suất Chiếu
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Cập nhật đơn giá VND cho ghế Thường, VIP và Ghế Đôi của suất chiếu đã chọn.
          </DialogDescription>
        </DialogHeader>

        {editingShowtime && (
          <>
            <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-600 space-y-1">
              <div>Phim: <strong className="text-slate-900">{editingShowtime.movieTitle}</strong></div>
              <div>Rạp: <strong>{editingShowtime.cinemaName}</strong> - {editingShowtime.roomName}</div>
            </div>

            {errorMsg && (
              <div role="alert" className="mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
              <div>
                <label htmlFor="price-edit-standard" className="block font-semibold text-slate-700 mb-1">
                  Giá Ghế Thường - Standard (VND)
                </label>
                <input
                  id="price-edit-standard"
                  type="number"
                  min="0"
                  step="5000"
                  value={standardPrice}
                  onChange={(e) => setStandardPrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>

              <div>
                <label htmlFor="price-edit-vip" className="block font-semibold text-amber-800 mb-1">
                  Giá Ghế VIP (VND)
                </label>
                <input
                  id="price-edit-vip"
                  type="number"
                  min="0"
                  step="5000"
                  value={vipPrice}
                  onChange={(e) => setVipPrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>

              <div>
                <label htmlFor="price-edit-couple" className="block font-semibold text-pink-800 mb-1">
                  Giá Ghế Đôi - Couple (VND)
                </label>
                <input
                  id="price-edit-couple"
                  type="number"
                  min="0"
                  step="5000"
                  value={couplePrice}
                  onChange={(e) => setCouplePrice(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingShowtime(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={mutation.isPending}
                  className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-xs transition"
                >
                  {mutation.isPending ? 'Đang lưu...' : 'Lưu Thay Đổi'}
                </button>
              </div>
            </form>
          </>
        )}
      </Dialog>
    </div>
  );
}

