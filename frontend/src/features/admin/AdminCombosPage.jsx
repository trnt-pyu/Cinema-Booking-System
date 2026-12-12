import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider.jsx';
import {
  createAdminProduct,
  deleteAdminProduct,
  getAdminProducts,
  updateAdminProduct,
} from './admin.api.js';
import { formatVnd } from '../../lib/format.js';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingState } from '@/components/common/LoadingState.jsx';
import { ErrorState } from '@/components/common/ErrorState.jsx';
import { EmptyState } from '@/components/common/EmptyState.jsx';

const INITIAL_FORM = {
  name: '',
  priceVnd: '0',
  description: '',
  imageUrl: '',
  isActive: true,
};

function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function AdminCombosPage() {
  const { token, user } = useAuth() || {};
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState(null);
  const [deletingCombo, setDeletingCombo] = useState(null);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [modalError, setModalError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const { data: response, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-products', user?.id || user?.userId || '', page, searchTerm, activeFilter],
    queryFn: () =>
      getAdminProducts(
        {
          page,
          limit: 20,
          q: searchTerm,
          isActive: activeFilter,
        },
        token,
      ),
  });

  const combos = response?.data || [];
  const pagination = response?.pagination || { page: 1, limit: 20, total: combos.length, totalPages: 0 };

  const invalidateProducts = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['booking-products'] });
  };

  const createMutation = useMutation({
    mutationFn: (payload) => createAdminProduct(payload, token),
    onSuccess: () => {
      invalidateProducts();
      setModalError(null);
      setIsModalOpen(false);
      setEditingCombo(null);
      setFeedback({ type: 'success', message: 'Đã thêm combo bắp nước mới.' });
    },
    onError: (err) => setModalError(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => updateAdminProduct(id, payload, token),
    onSuccess: () => {
      invalidateProducts();
      setModalError(null);
      setIsModalOpen(false);
      setEditingCombo(null);
      setFeedback({ type: 'success', message: 'Đã cập nhật combo thành công.' });
    },
    onError: (err) => setModalError(err.message),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }) => updateAdminProduct(id, { isActive }, token),
    onSuccess: (_data, variables) => {
      invalidateProducts();
      setFeedback({
        type: 'success',
        message: variables.isActive ? 'Đã mở bán lại combo.' : 'Đã tạm ngưng bán combo.',
      });
    },
    onError: (err) => setFeedback({ type: 'error', message: err.message }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => deleteAdminProduct(id, token),
    onSuccess: () => {
      invalidateProducts();
      setDeletingCombo(null);
      setFeedback({ type: 'success', message: 'Đã xóa combo khỏi danh mục.' });
    },
    onError: (err) => {
      setDeletingCombo(null);
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const handleOpenCreate = () => {
    setEditingCombo(null);
    setFormData(INITIAL_FORM);
    setFormErrors({});
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (combo) => {
    setEditingCombo(combo);
    setFormData({
      name: combo.name || '',
      priceVnd: String(combo.priceVnd ?? 0),
      description: combo.description || '',
      imageUrl: combo.imageUrl || '',
      isActive: Boolean(combo.isActive),
    });
    setFormErrors({});
    setModalError(null);
    setIsModalOpen(true);
  };

  const validate = () => {
    const errors = {};
    const trimmedName = formData.name.trim();
    const trimmedPrice = String(formData.priceVnd).trim();
    const parsedPrice = Number(trimmedPrice);
    const trimmedImage = formData.imageUrl.trim();

    if (!trimmedName) {
      errors.name = 'Tên combo không được để trống';
    } else if (trimmedName.length > 255) {
      errors.name = 'Tên combo tối đa 255 ký tự';
    }

    if (trimmedPrice === '' || !Number.isInteger(parsedPrice) || parsedPrice < 0) {
      errors.priceVnd = 'Giá bán phải là số nguyên không âm';
    } else if (parsedPrice > 2147483647) {
      errors.priceVnd = 'Giá bán vượt giới hạn cho phép';
    }

    if (formData.description.trim().length > 500) {
      errors.description = 'Mô tả combo tối đa 500 ký tự';
    }

    if (trimmedImage && !isValidHttpUrl(trimmedImage)) {
      errors.imageUrl = 'URL hình ảnh phải bắt đầu bằng http:// hoặc https://';
    } else if (trimmedImage.length > 500) {
      errors.imageUrl = 'URL hình ảnh tối đa 500 ký tự';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    setModalError(null);
    if (!validate()) return;

    const payload = {
      name: formData.name.trim(),
      priceVnd: Number(formData.priceVnd),
      description: formData.description.trim() || null,
      imageUrl: formData.imageUrl.trim() || null,
      isActive: Boolean(formData.isActive),
    };

    if (editingCombo) {
      updateMutation.mutate({ id: editingCombo.productId, payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6" data-testid="admin-combos-page">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-amber-50 text-amber-600 text-lg">🍿</span>
            <h2 className="text-xl font-bold text-slate-900">Quản Lý Combo Bắp Nước</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Thiết lập danh mục combo, giá bán và trạng thái mở bán tại bước Checkout.
          </p>
        </div>

        <Button type="button" onClick={handleOpenCreate}>
          + Thêm Combo Mới
        </Button>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="sm:col-span-2">
          <label htmlFor="combo-search" className="block font-semibold text-slate-700 mb-1">
            Tìm kiếm combo
          </label>
          <input
            id="combo-search"
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Nhập tên hoặc mô tả combo..."
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="combo-status-filter" className="block font-semibold text-slate-700 mb-1">
            Trạng thái bán
          </label>
          <select
            id="combo-status-filter"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="true">Đang bán</option>
            <option value="false">Tạm ngưng</option>
          </select>
        </div>
      </div>

      {/* Table / States */}
      {isLoading ? (
        <LoadingState message="Đang tải danh sách combo..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải danh sách combo"
          message={error?.message || 'Vui lòng thử lại sau.'}
          onRetry={() => refetch()}
        />
      ) : combos.length === 0 ? (
        <EmptyState
          title="Chưa có combo nào"
          description="Không tìm thấy combo bắp nước phù hợp với bộ lọc hiện tại."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Combo</th>
                  <th className="py-3 px-4">Giá bán</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Lượt đặt</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {combos.map((combo) => (
                  <tr key={combo.productId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 max-w-sm">
                      <div className="flex items-start gap-3">
                        {combo.imageUrl && isValidHttpUrl(combo.imageUrl) ? (
                          <img
                            src={combo.imageUrl}
                            alt={combo.name}
                            width={40}
                            height={40}
                            loading="lazy"
                            decoding="async"
                            className="h-10 w-10 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="h-10 w-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 font-bold">
                            🍿
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 break-words">{combo.name}</div>
                          {combo.description && (
                            <p className="text-[11px] text-slate-500 mt-0.5 break-words">{combo.description}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-bold text-blue-700 whitespace-nowrap">
                      {formatVnd(combo.priceVnd)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Badge
                        variant={combo.isActive ? 'outline' : 'secondary'}
                        className={combo.isActive ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : ''}
                      >
                        {combo.isActive ? 'Đang bán' : 'Tạm ngưng'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                      {combo.usedInBookings ?? 0} đơn
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenEdit(combo)}
                        >
                          Sửa
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={toggleActiveMutation.isPending}
                          onClick={() =>
                            toggleActiveMutation.mutate({
                              id: combo.productId,
                              isActive: !combo.isActive,
                            })
                          }
                        >
                          {combo.isActive ? 'Tạm ngưng' : 'Mở bán'}
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => setDeletingCombo(combo)}
                        >
                          Xóa
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-xs">
              <span className="text-slate-600">
                Trang {pagination.page} / {pagination.totalPages} ({pagination.total} combo)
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

      {/* Create / Edit Modal */}
      <Dialog
        open={isModalOpen}
        onClose={() => {
          setModalError(null);
          setIsModalOpen(false);
        }}
      >
        <DialogHeader>
          <DialogTitle>{editingCombo ? 'Cập Nhật Combo Bắp Nước' : 'Thêm Combo Bắp Nước Mới'}</DialogTitle>
          <DialogDescription>
            Nhập thông tin combo, đơn giá VND và trạng thái hiển thị tại Checkout.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          {modalError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              {modalError}
            </div>
          )}
          <div>
            <label htmlFor="combo-name" className="block font-semibold text-slate-700 mb-1">
              Tên combo <span className="text-rose-600">*</span>
            </label>
            <input
              id="combo-name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              aria-invalid={Boolean(formErrors.name)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            {formErrors.name && <p className="text-rose-600 mt-1">{formErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="combo-price" className="block font-semibold text-slate-700 mb-1">
              Giá bán (VND) <span className="text-rose-600">*</span>
            </label>
            <input
              id="combo-price"
              type="number"
              min="0"
              step="1000"
              value={formData.priceVnd}
              onChange={(e) => setFormData((prev) => ({ ...prev, priceVnd: e.target.value }))}
              aria-invalid={Boolean(formErrors.priceVnd)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            {formErrors.priceVnd && <p className="text-rose-600 mt-1">{formErrors.priceVnd}</p>}
          </div>

          <div>
            <label htmlFor="combo-description" className="block font-semibold text-slate-700 mb-1">
              Mô tả
            </label>
            <textarea
              id="combo-description"
              rows={2}
              value={formData.description}
              onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
              aria-invalid={Boolean(formErrors.description)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            {formErrors.description && <p className="text-rose-600 mt-1">{formErrors.description}</p>}
          </div>

          <div>
            <label htmlFor="combo-image-url" className="block font-semibold text-slate-700 mb-1">
              URL hình ảnh
            </label>
            <input
              id="combo-image-url"
              type="url"
              value={formData.imageUrl}
              onChange={(e) => setFormData((prev) => ({ ...prev, imageUrl: e.target.value }))}
              placeholder="https://..."
              aria-invalid={Boolean(formErrors.imageUrl)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            {formErrors.imageUrl && <p className="text-rose-600 mt-1">{formErrors.imageUrl}</p>}
          </div>

          <label className="flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={formData.isActive}
              onChange={(e) => setFormData((prev) => ({ ...prev, isActive: e.target.checked }))}
            />
            <span>Đang mở bán trên Checkout</span>
          </label>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setModalError(null);
                setIsModalOpen(false);
              }}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? 'Đang lưu...' : 'Lưu Combo'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Delete Confirm Modal */}
      <Dialog open={Boolean(deletingCombo)} onClose={() => setDeletingCombo(null)}>
        <DialogHeader>
          <DialogTitle>Xác nhận xóa combo?</DialogTitle>
          <DialogDescription>
            Combo <strong>{deletingCombo?.name}</strong> sẽ bị xóa vĩnh viễn nếu chưa phát sinh đơn đặt vé.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setDeletingCombo(null)}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleteMutation.isPending}
            onClick={() => deletingCombo && deleteMutation.mutate(deletingCombo.productId)}
          >
            {deleteMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
