import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getMovies, getCinemas, getCinemaById } from './movie.api.js';
import { MovieCard } from './MovieCard.jsx';
import { MovieFilters } from './MovieFilters.jsx';
import { MovieSearchBar } from './MovieSearchBar.jsx';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeCinemaId(value) {
  if (!value) return '';
  return UUID_REGEX.test(value) ? value.toLowerCase() : value;
}

export function MovieListPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [filters, setFilters] = useState({
    status: searchParams.get('status') || '',
    genre: searchParams.get('genre') || '',
    format: searchParams.get('format') || '',
    cinemaId: normalizeCinemaId(searchParams.get('cinemaId')),
    date: searchParams.get('date') || '',
    timeSlot: searchParams.get('timeSlot') || '',
    search: searchParams.get('search') || '',
    page: Number(searchParams.get('page')) || 1,
    limit: 8,
  });

  // Đồng bộ filters state khi query params trên URL thay đổi (VD: tìm kiếm từ header PublicLayout)
  useEffect(() => {
    const nextStatus = searchParams.get('status') || '';
    const nextSearch = searchParams.get('search') || searchParams.get('q') || '';
    const nextGenre = searchParams.get('genre') || '';
    const nextFormat = searchParams.get('format') || '';
    const nextCinemaId = normalizeCinemaId(searchParams.get('cinemaId'));
    const nextDate = searchParams.get('date') || '';
    const nextTimeSlot = searchParams.get('timeSlot') || '';
    const nextPage = Number(searchParams.get('page')) || 1;

    setFilters((prev) => {
      if (
        prev.status === nextStatus &&
        prev.search === nextSearch &&
        prev.genre === nextGenre &&
        prev.format === nextFormat &&
        prev.cinemaId === nextCinemaId &&
        prev.date === nextDate &&
        prev.timeSlot === nextTimeSlot &&
        prev.page === nextPage
      ) {
        return prev;
      }
      return {
        ...prev,
        status: nextStatus,
        search: nextSearch,
        genre: nextGenre,
        format: nextFormat,
        cinemaId: nextCinemaId,
        date: nextDate,
        timeSlot: nextTimeSlot,
        page: nextPage,
      };
    });
  }, [searchParams]);

  // Đồng bộ URL params khi filters thay đổi
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (filters.status) nextParams.set('status', filters.status);
    if (filters.genre) nextParams.set('genre', filters.genre);
    if (filters.format) nextParams.set('format', filters.format);
    if (filters.cinemaId) nextParams.set('cinemaId', filters.cinemaId);
    if (filters.date) nextParams.set('date', filters.date);
    if (filters.timeSlot) nextParams.set('timeSlot', filters.timeSlot);
    if (filters.search) nextParams.set('search', filters.search);
    if (filters.page > 1) nextParams.set('page', String(filters.page));
    setSearchParams(nextParams, { replace: true });
  }, [filters, setSearchParams]);

  // Query Movies
  const {
    data: moviesResponse,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['movies', filters],
    queryFn: () => getMovies(filters),
    keepPreviousData: true,
  });

  // Query Cinemas
  const { data: cinemas = [], isLoading: isCinemasLoading } = useQuery({
    queryKey: ['cinemas'],
    queryFn: getCinemas,
    staleTime: 5 * 60 * 1000,
  });

  const hasValidCinemaId = UUID_REGEX.test(filters.cinemaId);
  const normalizedCinemaId = hasValidCinemaId ? filters.cinemaId.toLowerCase() : '';
  const missingCinemaFromList = Boolean(
    hasValidCinemaId
    && !isCinemasLoading
    && !cinemas.some((c) => c.id?.toLowerCase() === normalizedCinemaId)
  );

  const { data: extraCinema } = useQuery({
    queryKey: ['cinema', normalizedCinemaId],
    queryFn: () => getCinemaById(normalizedCinemaId),
    enabled: missingCinemaFromList,
    staleTime: 5 * 60 * 1000,
  });

  const mergedCinemas = useMemo(() => {
    if (!extraCinema || cinemas.some((c) => c.id?.toLowerCase() === extraCinema.id?.toLowerCase())) {
      return cinemas;
    }
    return [...cinemas, extraCinema];
  }, [cinemas, extraCinema]);

  const movies = moviesResponse?.data || [];
  const pagination = moviesResponse?.pagination || { page: 1, limit: 8, total: movies.length, totalPages: 1 };

  const handlePageChange = (newPage) => {
    if (newPage >= 1 && newPage <= pagination.totalPages) {
      setFilters((prev) => ({ ...prev, page: newPage }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="space-y-6 pb-12" data-testid="movie-list-page">
      {/* Hero Header */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white rounded-2xl p-6 sm:p-8 shadow-md">
        <div className="max-w-3xl">
          <span className="inline-block px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-semibold uppercase tracking-wider mb-3">
            🎬 Khám Phá Điện Ảnh
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
            Danh Mục Phim Chiếu Rạp
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300">
            Xem ngay lịch chiếu phim mới nhất, bom tấn Hollywood và điện ảnh Việt Nam tại các cụm rạp hiện đại trên toàn quốc.
          </p>

          {/* Autocomplete Search in Hero */}
          <div className="mt-6 max-w-xl">
            <MovieSearchBar
              placeholder="Tên phim, diễn viên…"
              onSearch={(term) => setFilters((prev) => ({ ...prev, search: term, page: 1 }))}
            />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <MovieFilters
        filters={filters}
        onChange={setFilters}
        cinemas={mergedCinemas}
      />

      {/* Results Header */}
      <div className="flex items-center justify-between flex-wrap gap-2 px-1">
        <div className="text-sm font-semibold text-slate-700">
          {filters.search && (
            <span className="mr-2">Kết quả tìm kiếm cho &quot;{filters.search}&quot; • </span>
          )}
          <span>Hiển thị <strong className="text-blue-600">{movies.length}</strong> / {pagination.total} bộ phim</span>
        </div>

        {filters.search && (
          <button
            type="button"
            onClick={() => setFilters((prev) => ({ ...prev, search: '', page: 1 }))}
            className="text-xs text-rose-700 hover:underline font-semibold"
          >
            Bỏ tìm kiếm
          </button>
        )}
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="grid grid-cols-1 min-[350px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6" data-testid="movie-loading-skeleton">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs animate-pulse">
              <div className="aspect-2/3 bg-slate-200" />
              <div className="p-4 space-y-3">
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-200 rounded w-1/2" />
                <div className="h-8 bg-slate-200 rounded mt-4" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!isLoading && isError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-8 text-center" data-testid="movie-error-state">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-base font-bold text-rose-900">Không thể tải danh sách phim</h2>
          <p className="mt-1 text-xs text-rose-700 max-w-md mx-auto">
            {error?.message || 'Đã xảy ra lỗi khi kết nối máy chủ. Vui lòng thử lại sau.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-4 px-4 py-2 bg-rose-600 text-white rounded-lg text-xs font-semibold hover:bg-rose-700 transition"
          >
            Thử lại ngay
          </button>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !isError && movies.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center shadow-xs" data-testid="movie-empty-state">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4 text-3xl">
            🎬
          </div>
          <h2 className="text-lg font-bold text-slate-900">Không tìm thấy phim phù hợp</h2>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            Hiện tại không có bộ phim nào khớp với các tiêu chí lọc hoặc từ khóa bạn đã chọn.
          </p>
          <button
            type="button"
            onClick={() => setFilters({ status: '', genre: '', format: '', cinemaId: '', date: '', timeSlot: '', search: '', page: 1, limit: 8 })}
            className="mt-5 px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-semibold hover:bg-blue-700 transition shadow-xs"
          >
            Xóa tất cả bộ lọc
          </button>
        </div>
      )}

      {/* Movies Grid (Responsive: 350px+ 2 cols, 768px 2-3 col, 1280px 4 col) */}
      {!isLoading && !isError && movies.length > 0 && (
        <div
          className="grid grid-cols-1 min-[350px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6"
          data-testid="movie-grid"
        >
          {movies.map((movie) => (
            <MovieCard key={movie.id} movie={movie} />
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {!isLoading && !isError && pagination.totalPages > 1 && (
        <nav
          className="flex items-center justify-center gap-2 pt-6 border-t border-slate-200"
          aria-label="Phân trang danh sách phim"
          data-testid="movie-pagination"
        >
          <button
            type="button"
            onClick={() => handlePageChange(pagination.page - 1)}
            disabled={pagination.page <= 1}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            ← Trang trước
          </button>

          {Array.from({ length: pagination.totalPages }).map((_, idx) => {
            const pageNum = idx + 1;
            const isCurrent = pageNum === pagination.page;
            return (
              <button
                key={pageNum}
                type="button"
                onClick={() => handlePageChange(pageNum)}
                aria-current={isCurrent ? 'page' : undefined}
                className={`w-9 h-9 rounded-lg text-xs font-semibold transition ${
                  isCurrent
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {pageNum}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => handlePageChange(pagination.page + 1)}
            disabled={pagination.page >= pagination.totalPages}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            Trang sau →
          </button>
        </nav>
      )}
    </div>
  );
}

