import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getMovies } from '../movies/movie.api.js';
import { MovieCard } from '../movies/MovieCard.jsx';
import { MovieSearchBar } from '../movies/MovieSearchBar.jsx';
import { ErrorState } from '@/components/common/ErrorState';

export function HomePage() {
  const [activeTab, setActiveTab] = useState('now_showing');

  // Movies query
  const {
    data: moviesResponse,
    isLoading: isMoviesLoading,
    isError: isMoviesError,
    error: moviesError,
    refetch: refetchMovies,
  } = useQuery({
    queryKey: ['home-movies', activeTab],
    queryFn: () => getMovies({ status: activeTab, limit: 4 }),
  });

  const movies = moviesResponse?.data || [];

  return (
    <div className="space-y-10 pb-12" data-testid="home-page">
      {/* Hero Banner Section */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white p-6 sm:p-12 shadow-xl">
        <div className="relative z-10 max-w-2xl space-y-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-300 text-xs font-semibold uppercase tracking-wider">
            CineNova · Đặt vé xem phim
          </span>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
            Đặt Vé Xem Phim Nhanh Chóng & Dễ Dàng
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Trải nghiệm thế giới điện ảnh đỉnh cao với âm thanh sống động, màn hình sắc nét và ghế ngồi êm ái tại hệ thống rạp toàn quốc.
          </p>

          {/* Autocomplete Search Bar */}
          <div className="pt-2 max-w-xl">
            <MovieSearchBar placeholder="Tìm kiếm phim, rạp chiếu, diễn viên..." />
          </div>

          {/* Quick Stats or Highlights */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-4 text-xs sm:text-sm text-slate-300">
            <div className="flex items-center gap-2">
              <span className="text-emerald-400 font-bold">✓</span>
              <span>Chọn ghế trực quan</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-emerald-400 font-bold">✓</span>
              <span>Vé điện tử QR code</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-emerald-400 font-bold">✓</span>
              <span>Thanh toán mô phỏng</span>
            </div>
          </div>
        </div>

        {/* Decorative Background Blob */}
        <div className="absolute -right-20 -bottom-20 w-96 h-96 rounded-full bg-blue-600/10 blur-3xl pointer-events-none" />
        <div className="absolute right-10 top-10 w-64 h-64 rounded-full bg-indigo-500/10 blur-2xl pointer-events-none" />
      </section>

      {/* Featured Movies Catalog Section */}
      <section className="space-y-6" data-testid="home-movie-section">
        <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              Phim Đang & Sắp Chiếu
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Cập nhật lịch chiếu sớm nhất từ các phòng chiếu tiêu chuẩn, 3D và IMAX
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl text-xs font-semibold" role="tablist" aria-label="Danh mục phim trang chủ">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'now_showing'}
              onClick={() => setActiveTab('now_showing')}
              className={`px-3 py-1.5 rounded-lg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${activeTab === 'now_showing'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              🎬 Đang Chiếu
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'coming_soon'}
              onClick={() => setActiveTab('coming_soon')}
              className={`px-3 py-1.5 rounded-lg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${activeTab === 'coming_soon'
                ? 'bg-white text-purple-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              ✨ Sắp Chiếu
            </button>
          </div>
        </div>

        {/* Movies Grid */}
        {isMoviesLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 animate-pulse">
                <div className="aspect-2/3 bg-slate-200 rounded-lg" />
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-200 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : isMoviesError ? (
          <ErrorState
            title="Không thể tải danh sách phim"
            message={moviesError?.message || 'Không thể kết nối máy chủ phim. Vui lòng thử lại.'}
            onRetry={() => refetchMovies()}
          />
        ) : movies.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {movies.map((movie) => (
              <MovieCard key={movie.id} movie={movie} />
            ))}
          </div>
        ) : (
          <div className="text-center py-10 bg-white rounded-xl border border-slate-200">
            <p className="text-sm text-slate-500">Chưa có danh sách phim cho danh mục này.</p>
          </div>
        )}

        {/* View All Movies Button */}
        <div className="text-center pt-2">
          <Link
            to={`/movies?status=${activeTab}`}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-blue-600 text-blue-600 text-xs font-bold hover:bg-blue-50 transition shadow-xs"
          >
            <span>Xem Tất Cả Phim Chiếu Rạp</span>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </Link>
        </div>
      </section>

    </div>
  );
}
