import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getMovies } from '../movies/movie.api.js';
import { Film, CalendarDays, ArrowUpRight } from 'lucide-react';
import { MoviePoster } from '../movies/MoviePoster.jsx';
import { MovieCard } from '../movies/MovieCard.jsx';
import { MovieSearchBar } from '../movies/MovieSearchBar.jsx';
import { ErrorState } from '@/components/common/ErrorState';
import { loadFeaturedMovie } from './home-featured.js';

export function HomePage() {
  const [activeTab, setActiveTab] = useState('now_showing');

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
  const featuredQuery = useQuery({
    queryKey: ['home-featured'],
    queryFn: loadFeaturedMovie,
    refetchInterval: 30_000,
  });
  const featured = !featuredQuery.isError && featuredQuery.data?.lastStartsAt > Date.now()
    ? featuredQuery.data.movie : null;

  return (
    <div className="space-y-10 pb-12" data-testid="home-page">
      <section className="relative grid items-center gap-6 rounded-2xl bg-slate-950 px-5 py-7 text-white sm:px-8 md:grid-cols-[minmax(0,1fr)_40%] lg:px-12 lg:py-10">
        <div className="relative z-20 min-w-0">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-300">
            <Film aria-hidden="true" className="size-4" /> CineNova
          </p>
          <h1 className="mt-3 text-3xl font-black leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            {import.meta.env.MODE === 'cloud-preview' ? 'Khám phá phim chiếu rạp' : 'Đặt Vé Xem Phim'}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-slate-300 sm:text-base">
            {import.meta.env.MODE === 'cloud-preview' ? 'Xem suất chiếu và thử chọn ghế. Đặt vé và thanh toán chỉ trình diễn trên Docker local.' : 'Chọn suất chiếu, chọn ghế và nhận vé điện tử. Thanh toán mô phỏng, không thu tiền thật.'}
          </p>
          <div className="mt-6 max-w-lg">
            <MovieSearchBar placeholder="Tên phim, diễn viên, thể loại…" />
          </div>
        </div>
        <div className="min-w-0 md:min-h-64">
          {featured && (
            <Link to={`/movies/${featured.id}#showtimes`}
              aria-label={`Xem suất chiếu · ${featured.title}`}
              className="group flex items-center gap-4 rounded-xl border border-white/15 bg-white/5 p-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-300 md:min-h-64 md:flex-col md:justify-center lg:flex-row lg:p-5">
              <div className="aspect-2/3 w-16 shrink-0 overflow-hidden rounded-lg md:w-24 lg:w-32 xl:w-40">
                <MoviePoster src={featured.posterUrl} title={featured.title} priority />
              </div>
              <div className="min-w-0 space-y-2 md:text-center lg:text-left">
                <p className="text-xs font-medium text-sky-300">Đang chiếu tại CineNova</p>
                <h2 className="line-clamp-3 text-lg font-bold leading-tight wrap-anywhere xl:text-2xl">{featured.title}</h2>
                <p className="text-xs text-slate-300">{[featured.format, featured.durationMinutes && featured.durationMinutes + ' phút'].filter(Boolean).join(' · ')}</p>
                <span className="inline-flex items-center gap-1 text-sm font-bold group-hover:underline">
                  Xem suất chiếu <ArrowUpRight aria-hidden="true" className="size-4" />
                </span>
              </div>
            </Link>
          )}
          {!featured && (featuredQuery.isPending ? (
            <p role="status" className="text-sm text-slate-300">Đang tải phim nổi bật…</p>
          ) : featuredQuery.isError ? (
            <div role="alert" className="space-y-2 text-sm text-slate-300">
              <p>Không thể tải phim nổi bật.</p>
              <button type="button" className="min-h-10 rounded-lg border border-white/40 px-3 focus-visible:outline-2 focus-visible:outline-sky-300" onClick={() => featuredQuery.refetch()}>Thử lại</button>
            </div>
          ) : (
            <p className="text-sm text-slate-300">Chưa có phim nổi bật với suất chiếu đang mở bán.</p>
          ))}
        </div>
      </section>

      {/* Featured Movies Catalog Section */}
      <section className="space-y-6" data-testid="home-movie-section">
        <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              Phim Đang & Sắp Chiếu
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Lịch chiếu mô phỏng tại CineNova · Giờ Việt Nam
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl text-xs font-semibold" role="tablist" aria-label="Danh mục phim trang chủ">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'now_showing'}
              onClick={() => setActiveTab('now_showing')}
              className={`min-h-10 px-3 py-2 rounded-lg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${activeTab === 'now_showing'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Film aria-hidden="true" className="mr-1 inline size-4" /> Đang Chiếu
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'coming_soon'}
              onClick={() => setActiveTab('coming_soon')}
              className={`min-h-10 px-3 py-2 rounded-lg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${activeTab === 'coming_soon'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <CalendarDays aria-hidden="true" className="mr-1 inline size-4" /> Sắp Chiếu
            </button>
          </div>
        </div>

        {/* Movies Grid */}
        {isMoviesLoading ? (
          <div className="grid grid-cols-1 min-[350px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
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
          <div className="grid grid-cols-1 min-[350px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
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
