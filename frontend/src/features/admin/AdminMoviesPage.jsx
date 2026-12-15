import { createMovieSchema } from './admin.schemas.js';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getMovies } from '../movies/movie.api.js';
import { createMovie, updateMovie, deleteMovie } from './admin.api.js';
import { AgeRatingBadge, FormatBadge, MovieStatusBadge } from '../movies/MovieBadges.jsx';
import { MoviePoster } from '../movies/MoviePoster.jsx';
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function AdminMoviesPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [toast, setToast] = useState(null);

  // Form State
  const initialFormState = {
    title: '',
    durationMinutes: 120,
    genre: 'Hành động, Phiêu lưu',
    director: '',
    cast: '',
    releaseDate: new Date().toISOString().split('T')[0],
    rating: 'P',
    format: '2D',
    language: 'Tiếng Việt - Phụ đề Tiếng Anh',
    status: 'now_showing',
    posterUrl: '',
    trailerUrl: '',
    description: '',
  };
  const [formData, setFormData] = useState(initialFormState);
  const [formErrors, setFormErrors] = useState({});

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Query Movies
  const { data: moviesResponse, isLoading, isError: moviesFailed, error: moviesError, refetch: refetchMovies } = useQuery({
    queryKey: ['admin-movies', statusFilter, searchTerm],
    queryFn: () => getMovies({ status: statusFilter, search: searchTerm, limit: 50 }),
  });

  const movies = moviesResponse?.data || [];
  const totalMovies = moviesResponse?.pagination?.total ?? movies.length;

  // Mutations
  const createMutation = useMutation({
    mutationFn: (payload) => createMovie(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-movies'] });
      queryClient.invalidateQueries({ queryKey: ['movies'] });
      setIsModalOpen(false);
      showToast('Thêm phim mới vào danh mục thành công!');
    },
    onError: (err) => showToast(`Lỗi tạo phim: ${err.message}`, 'error'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => updateMovie(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-movies'] });
      queryClient.invalidateQueries({ queryKey: ['movies'] });
      setIsModalOpen(false);
      setEditingMovie(null);
      showToast('Cập nhật thông tin phim thành công!');
    },
    onError: (err) => showToast(`Lỗi cập nhật: ${err.message}`, 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => deleteMovie(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-movies'] });
      queryClient.invalidateQueries({ queryKey: ['movies'] });
      setDeletingId(null);
      showToast('Đã xóa phim khỏi hệ thống!');
    },
    onError: (err) => {
      setDeletingId(null);
      showToast(`Lỗi xóa: ${err.message}`, 'error');
    },
  });

  const handleOpenCreate = () => {
    setEditingMovie(null);
    setFormData(initialFormState);
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleOpenEdit = (movie) => {
    setEditingMovie(movie);
    setFormData({
      title: movie.title || '',
      durationMinutes: movie.durationMinutes || 120,
      genre: movie.genre || '',
      director: movie.director || '',
      cast: movie.cast || '',
      releaseDate: movie.releaseDate || '',
      rating: movie.rating || 'P',
      format: movie.format || '2D',
      language: movie.language || 'Tiếng Việt',
      status: movie.status || 'now_showing',
      posterUrl: movie.posterUrl || '',
      trailerUrl: movie.trailerUrl || '',
      description: movie.description || '',
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const validateForm = () => {
    const errs = {};
    const result = createMovieSchema.safeParse(formData);
    if (!result.success) for (const issue of result.error.issues) errs[issue.path[0]] ||= issue.message;
    if (!formData.releaseDate) errs.releaseDate = 'Vui lòng chọn ngày khởi chiếu';
    if (Object.keys(errs).some((key) => !['title', 'durationMinutes', 'releaseDate'].includes(key))) {
      showToast('Thông tin phim không hợp lệ. Vui lòng kiểm tra các trường đã nhập.', 'error');
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    if (editingMovie) {
      updateMutation.mutate({ id: editingMovie.id, payload: formData });
    } else {
      createMutation.mutate(formData);
    }
  };

  return (
    <div className="space-y-6" data-testid="admin-movies-page">
      {moviesFailed && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <span>Không tải được danh sách phim từ API: {moviesError?.message || 'Lỗi không xác định'}</span>
          <button
            type="button"
            onClick={() => refetchMovies()}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition"
          >
            Thử lại
          </button>
        </div>
      )}
      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 transition animate-in fade-in duration-200 ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <span>{toast.type === 'error' ? '❌' : '✅'}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-blue-50 text-blue-600 text-lg">🎬</span>
            <h2 className="text-xl font-bold text-slate-900">Quản Lý Danh Mục Phim</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Tổng cộng: <strong>{totalMovies}</strong> bộ phim trong cơ sở dữ liệu
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 shadow-sm transition shrink-0"
        >
          <span>+ Thêm Phim Mới</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:w-72 relative">
          <input
            type="text"
            aria-label="Tìm kiếm phim theo tên hoặc đạo diễn"
            placeholder="Tìm kiếm phim theo tên, đạo diễn..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          />
          <svg className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          {['', 'now_showing', 'coming_soon', 'ended'].map((statusKey) => (
            <button
              key={statusKey}
              type="button"
              onClick={() => setStatusFilter(statusKey)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                statusFilter === statusKey
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {statusKey === '' ? 'Tất Cả' : statusKey === 'now_showing' ? 'Đang Chiếu' : statusKey === 'coming_soon' ? 'Sắp Chiếu' : 'Ngừng Chiếu'}
            </button>
          ))}
        </div>
      </div>

      {/* Movie Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách phim...</div>
        ) : movies.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <p className="text-base font-semibold">Chưa có bộ phim nào phù hợp</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Poster</th>
                  <th className="py-3 px-4">Tên Phim & Thể Loại</th>
                  <th className="py-3 px-4">Độ Tuổi & Định Dạng</th>
                  <th className="py-3 px-4">Thời Lượng</th>
                  <th className="py-3 px-4">Khởi Chiếu</th>
                  <th className="py-3 px-4">Trạng Thái</th>
                  <th className="py-3 px-4 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                {movies.map((movie) => (
                  <tr key={movie.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4">
                      <div className="w-10 h-14 rounded-md overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                        <MoviePoster src={movie.posterUrl} title={movie.title} compact />
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-bold text-sm text-slate-900 truncate">{movie.title}</div>
                      <div className="text-slate-500 text-[11px] truncate mt-0.5">{movie.genre || 'Chưa phân loại'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <AgeRatingBadge rating={movie.rating} size="sm" />
                        <FormatBadge format={movie.format} size="sm" />
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {movie.durationMinutes} phút
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                      {movie.releaseDate || 'N/A'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <MovieStatusBadge status={movie.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(movie)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-blue-600 hover:bg-blue-50 font-semibold transition"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingId(movie.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 font-semibold transition"
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tạo / Sửa Phim */}
      <Dialog
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        className="max-w-2xl"
      >
        <DialogHeader className="pb-4 border-b border-slate-100 mb-4">
          <DialogTitle className="font-bold text-base text-slate-900">
            {editingMovie ? 'Chỉnh Sửa Thông Tin Phim' : 'Thêm Phim Mới Vào Danh Mục'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Điền thông tin chi tiết để thêm hoặc cập nhật phim trong danh mục rạp.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="admin-movie-title" className="block font-semibold text-slate-700 mb-1">
                Tên phim <span className="text-rose-600">*</span>
              </label>
              <input
                id="admin-movie-title"
                type="text"
                aria-invalid={Boolean(formErrors.title)}
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                placeholder="VD: Dune: Hành Tinh Cát 2"
              />
              {formErrors.title && <p className="text-rose-600 text-[11px] mt-1">{formErrors.title}</p>}
            </div>

            <div>
              <label htmlFor="admin-movie-duration" className="block font-semibold text-slate-700 mb-1">
                Thời lượng (phút) <span className="text-rose-600">*</span>
              </label>
              <input
                id="admin-movie-duration"
                type="number"
                aria-invalid={Boolean(formErrors.durationMinutes)}
                value={formData.durationMinutes}
                onChange={(e) => setFormData({ ...formData, durationMinutes: Number(e.target.value) })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {formErrors.durationMinutes && <p className="text-rose-600 text-[11px] mt-1">{formErrors.durationMinutes}</p>}
            </div>

            <div>
              <label htmlFor="admin-movie-genre" className="block font-semibold text-slate-700 mb-1">Thể loại</label>
              <input
                id="admin-movie-genre"
                type="text"
                value={formData.genre}
                onChange={(e) => setFormData({ ...formData, genre: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                placeholder="VD: Tâm lý, Tình cảm"
              />
            </div>

            <div>
              <label htmlFor="admin-movie-director" className="block font-semibold text-slate-700 mb-1">Đạo diễn</label>
              <input
                id="admin-movie-director"
                type="text"
                value={formData.director}
                onChange={(e) => setFormData({ ...formData, director: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                placeholder="VD: Denis Villeneuve"
              />
            </div>

            <div>
              <label htmlFor="admin-movie-release-date" className="block font-semibold text-slate-700 mb-1">
                Ngày khởi chiếu <span className="text-rose-600">*</span>
              </label>
              <input
                id="admin-movie-release-date"
                type="date"
                aria-invalid={Boolean(formErrors.releaseDate)}
                value={formData.releaseDate}
                onChange={(e) => setFormData({ ...formData, releaseDate: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {formErrors.releaseDate && <p className="text-rose-600 text-[11px] mt-1">{formErrors.releaseDate}</p>}
            </div>

            <div>
              <label htmlFor="admin-movie-rating" className="block font-semibold text-slate-700 mb-1">Độ tuổi</label>
              <select
                id="admin-movie-rating"
                value={formData.rating}
                onChange={(e) => setFormData({ ...formData, rating: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              >
                <option value="P">P - Phổ biến mọi lứa tuổi</option>
                <option value="K">K - Dưới 13 tuổi có phụ huynh</option>
                <option value="T13">T13 - Khán giả từ 13 tuổi</option>
                <option value="T16">T16 - Khán giả từ 16 tuổi</option>
                <option value="T18">T18 - Khán giả từ 18 tuổi</option>
              </select>
            </div>

            <div>
              <label htmlFor="admin-movie-format" className="block font-semibold text-slate-700 mb-1">Định dạng</label>
              <select
                id="admin-movie-format"
                value={formData.format}
                onChange={(e) => setFormData({ ...formData, format: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              >
                <option value="2D">2D Digital</option>
                <option value="3D">3D Digital</option>
                <option value="IMAX">IMAX Laser</option>
              </select>
            </div>

            <div>
              <label htmlFor="admin-movie-status" className="block font-semibold text-slate-700 mb-1">Trạng thái phát hành</label>
              <select
                id="admin-movie-status"
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              >
                <option value="now_showing">Đang chiếu (now_showing)</option>
                <option value="coming_soon">Sắp chiếu (coming_soon)</option>
                <option value="ended">Ngừng chiếu (ended)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="admin-movie-cast" className="block font-semibold text-slate-700 mb-1">Diễn viên chính</label>
            <input
              id="admin-movie-cast"
              type="text"
              value={formData.cast}
              onChange={(e) => setFormData({ ...formData, cast: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              placeholder="VD: Timothée Chalamet, Zendaya..."
            />
          </div>

          <div>
            <label htmlFor="admin-movie-poster" className="block font-semibold text-slate-700 mb-1">Poster URL</label>
            <input
              id="admin-movie-poster"
              type="text"
              value={formData.posterUrl}
              onChange={(e) => setFormData({ ...formData, posterUrl: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              placeholder="/posters/b12-movie-01.svg hoặc https://..."
            />
          </div>

          <div>
            <label htmlFor="admin-movie-trailer" className="block font-semibold text-slate-700 mb-1">Trailer URL</label>
            <input
              id="admin-movie-trailer"
              type="url"
              value={formData.trailerUrl}
              onChange={(e) => setFormData({ ...formData, trailerUrl: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              placeholder="https://youtube.com/..."
            />
          </div>

          <div>
            <label htmlFor="admin-movie-description" className="block font-semibold text-slate-700 mb-1">Tóm tắt nội dung</label>
            <textarea
              id="admin-movie-description"
              rows={3}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              placeholder="Mô tả cốt truyện bộ phim..."
            />
          </div>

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
              disabled={createMutation.isPending || updateMutation.isPending}
              className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-xs transition"
            >
              {createMutation.isPending || updateMutation.isPending ? 'Đang lưu...' : 'Lưu Phim'}
            </button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deletingId)}
        onClose={() => setDeletingId(null)}
        className="max-w-sm text-center"
      >
        <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3 text-xl" aria-hidden="true">
          ⚠️
        </div>
        <DialogTitle className="font-bold text-base text-slate-900">Xác nhận xóa phim?</DialogTitle>
        <DialogDescription className="text-xs text-slate-600 mt-2">
          Hành động này sẽ gỡ bỏ bộ phim khỏi danh mục hệ thống. Bạn có chắc chắn muốn tiếp tục?
        </DialogDescription>
        <div className="mt-5 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setDeletingId(null)}
            className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={() => deleteMutation.mutate(deletingId)}
            disabled={deleteMutation.isPending}
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 shadow-xs"
          >
            {deleteMutation.isPending ? 'Đang xóa...' : 'Xóa Phim'}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

