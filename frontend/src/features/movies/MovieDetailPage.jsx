import { useState, useMemo, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getMovieById, getShowtimes, getCinemas } from './movie.api.js';
import { AgeRatingBadge, FormatBadge, MovieStatusBadge } from './MovieBadges.jsx';
import { MoviePoster } from './MoviePoster.jsx';
import { formatVnd, formatVietnamTime } from '../../lib/format.js';
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { extractYouTubeEmbedUrl, isDemoShowcaseVideo } from './movie-media.js';

export { extractYouTubeEmbedUrl, isDemoShowcaseVideo };

function getVietnamHour(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    hour12: false,
  }).format(date);
  const hour = Number(hourStr);
  return hour === 24 ? 0 : hour;
}

function matchesTimeSlot(startsAt, timeSlot) {
  if (!timeSlot) return true;
  const hour = getVietnamHour(startsAt);
  if (hour === null) return false;
  if (timeSlot === 'morning') return hour < 12;
  if (timeSlot === 'afternoon') return hour >= 12 && hour < 18;
  if (timeSlot === 'evening') return hour >= 18;
  return true;
}

export function MovieDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hash, pathname, search } = useLocation();

  // 7 ngày tiếp theo tính từ hôm nay
  const dateOptions = useMemo(() => {
    const list = [];
    // Both labels and request dates use the cinema's calendar, even across a client DST change.
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(today + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + i);
      const iso = d.toISOString().slice(0, 10);
      let label = `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
      if (i === 0) label = `Hôm nay (${label})`;
      else if (i === 1) label = `Ngày mai (${label})`;
      else {
        const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
        label = `${days[d.getUTCDay()]} (${label})`;
      }
      list.push({ date: iso, label });
    }
    return list;
  }, []);

  const [selectedDate, setSelectedDate] = useState(dateOptions[0].date);
  const [selectedCinemaId, setSelectedCinemaId] = useState('');
  const [selectedTimeSlot, setSelectedTimeSlot] = useState('');
  const trailerButton = useRef(null);
  const [showTrailer, setShowTrailer] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  // Query Movie Detail
  const {
    data: movie,
    isLoading: isMovieLoading,
    isError: isMovieError,
  } = useQuery({
    queryKey: ['movie', id],
    queryFn: () => getMovieById(id),
  });

  // Query Cinemas
  const { data: cinemas = [] } = useQuery({
    queryKey: ['cinemas'],
    queryFn: getCinemas,
    staleTime: 5 * 60 * 1000,
  });

  // Query Showtimes
  const {
    data: showtimesResponse,
    isLoading: isShowtimesLoading,
  } = useQuery({
    queryKey: ['showtimes', id, selectedCinemaId, selectedDate],
    queryFn: () =>
      getShowtimes({
        movieId: id,
        cinemaId: selectedCinemaId || undefined,
        date: selectedDate || undefined,
        status: 'on_sale',
      }),
    enabled: Boolean(id),
  });

  const showtimes = useMemo(
    () => (showtimesResponse?.data || []).filter((st) => matchesTimeSlot(st.startsAt, selectedTimeSlot)),
    [showtimesResponse?.data, selectedTimeSlot],
  );

  // Nhóm suất chiếu theo Cụm rạp
  const groupedShowtimes = useMemo(() => {
    const groups = {};
    showtimes.forEach((st) => {
      const cId = st.cinemaId || 'default-cinema';
      const cName = st.cinemaName || 'Cụm Rạp Chiếu Phim';
      if (!groups[cId]) {
        groups[cId] = {
          cinemaId: cId,
          cinemaName: cName,
          showtimes: [],
        };
      }
      groups[cId].showtimes.push(st);
    });
    return Object.values(groups);
  }, [showtimes]);

  useEffect(() => {
    if (movie && hash === '#showtimes') document.getElementById('showtimes')?.scrollIntoView?.();
  }, [movie, hash]);

  function closeTrailer() {
    setShowTrailer(false);
    if (hash === '#trailer') {
      navigate({ pathname, search, hash: '' }, { replace: true });
    }
  }

  if (isMovieLoading) {
    return (
      <div className="py-12 flex justify-center items-center" data-testid="movie-detail-loading">
        <div className="text-center space-y-3">
          <svg className="w-10 h-10 text-blue-600 animate-spin mx-auto" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          <p className="text-sm text-slate-500 font-medium">Đang tải thông tin phim...</p>
        </div>
      </div>
    );
  }

  if (isMovieError || !movie) {
    return (
      <div className="py-16 text-center" data-testid="movie-detail-error">
        <h1 className="text-2xl font-bold text-slate-900">Không tìm thấy thông tin phim</h1>
        <p className="mt-2 text-sm text-slate-600">Phim bạn đang tìm không tồn tại hoặc đã ngừng phát hành.</p>
        <Link
          to="/movies"
          className="mt-6 inline-block px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-semibold hover:bg-blue-700 transition"
        >
          ← Quay lại danh mục phim
        </Link>
      </div>
    );
  }

  const isComingSoon = movie.status === 'coming_soon';

  const getMinPrice = (prices = []) => {
    const amounts = (prices || [])
      .map((p) => p.amountVnd ?? p.amount_vnd)
      .filter((amount) => amount !== null && amount !== undefined && amount !== '')
      .map(Number)
      .filter((amount) => Number.isInteger(amount) && amount >= 0);
    return amounts.length > 0 ? Math.min(...amounts) : null;
  };

  return (
    <div className="space-y-8 pb-16" data-testid="movie-detail-page">
      {/* Breadcrumb / Back button */}
      <div>
        <Link
          to="/movies"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Quay lại danh sách phim
        </Link>
      </div>

      {/* Movie Hero Section */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-6 sm:p-8">
          {/* Poster Column */}
          <div className="md:col-span-4 lg:col-span-3">
            <div className="relative aspect-2/3 rounded-xl overflow-hidden shadow-md bg-slate-100 border border-slate-200">
              <MoviePoster src={movie.posterUrl} title={movie.title} priority />
              <div className="absolute top-3 left-3">
                <AgeRatingBadge rating={movie.rating} size="md" />
              </div>
              <div className="absolute top-3 right-3">
                <FormatBadge format={movie.format} size="md" />
              </div>
            </div>

            {/* Quick Action under Poster */}
            {extractYouTubeEmbedUrl(movie.trailerUrl) && !isDemoShowcaseVideo(movie.trailerUrl) && (
              <button
                type="button"
                ref={trailerButton}
                onClick={() => setShowTrailer(true)}
                className="mt-4 w-full py-2.5 px-4 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center justify-center gap-2 transition"
              >
                <svg className="w-4 h-4 text-rose-600" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
                Xem trailer
              </button>
            )}
          </div>

          {/* Info Column */}
          <div className="md:col-span-8 lg:col-span-9 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <MovieStatusBadge status={movie.status} />
                <span className="text-xs text-slate-500 font-medium">
                  {movie.durationMinutes} phút
                </span>
                <span>•</span>
                <span className="text-xs text-slate-500 font-medium">
                  {movie.language || 'Tiếng Việt'}
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 leading-tight">
                {movie.title}
              </h1>

              {/* Metadata List */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100">
                <div>
                  <span className="font-semibold text-slate-500 block">Đạo diễn:</span>
                  <span className="text-slate-800 font-medium">{movie.director || 'Đang cập nhật'}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 block">Diễn viên:</span>
                  <span className="text-slate-800 font-medium">{movie.cast || 'Đang cập nhật'}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 block">Thể loại:</span>
                  <span className="text-slate-800 font-medium">{movie.genre || 'Đang cập nhật'}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-500 block">Khởi chiếu:</span>
                  <span className="text-slate-800 font-medium">{movie.releaseDate || 'Đang cập nhật'}</span>
                </div>
              </div>

              {/* Synopsis */}
              <div className="pt-3 border-t border-slate-100">
                <h2 className="text-sm font-bold text-slate-900 mb-2">Tóm tắt nội dung</h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {movie.description || 'Chưa có thông tin tóm tắt cho bộ phim này.'}
                </p>
              </div>
            </div>

            {/* CTA Button */}
            {!isComingSoon ? (
              <div className="pt-4 border-t border-slate-100 flex items-center gap-4">
                <a
                  href="#showtimes"
                  className="px-6 py-3 rounded-xl bg-blue-700 text-white text-sm font-bold shadow-md hover:bg-blue-800 transition"
                >
                  {import.meta.env.MODE === 'cloud-preview' ? 'Xem lịch chiếu' : '🎟️ Xem Lịch Chiếu & Đặt Vé'}
                </a>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-900">
                <strong>Phim sắp phát hành:</strong> Lịch chiếu dự kiến sẽ được mở bán trước 3 - 5 ngày khởi chiếu. Hãy đón xem!
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Showtime Section */}
      <section id="showtimes" className="scroll-mt-20 space-y-6 pt-4" data-testid="movie-showtime-section">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              {import.meta.env.MODE === 'cloud-preview' ? 'Lịch chiếu và sơ đồ ghế' : 'Lịch Chiếu & Đặt Vé'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Chọn ngày, cụm rạp và suất chiếu thuận tiện nhất cho bạn
            </p>
          </div>
        </div>

        {/* Date Selector Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none" role="tablist">
          {dateOptions.map((opt) => {
            const isSelected = opt.date === selectedDate;
            return (
              <button
                key={opt.date}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedDate(opt.date)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Cinema & Time Slot Filter */}
        <div className="flex flex-wrap items-center gap-4 bg-white p-3.5 rounded-xl border border-slate-200">
          <div className="flex items-center gap-3">
            <label htmlFor="cinema-select" className="text-xs font-semibold text-slate-700 shrink-0">
              Lọc theo rạp:
            </label>
            <select
              id="cinema-select"
              value={selectedCinemaId}
              onChange={(e) => setSelectedCinemaId(e.target.value)}
              className="w-full sm:w-72 px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả các rạp ({cinemas.length})</option>
              {cinemas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="time-slot-select" className="text-xs font-semibold text-slate-700 shrink-0">
              Khung giờ:
            </label>
            <select
              id="time-slot-select"
              value={selectedTimeSlot}
              onChange={(e) => setSelectedTimeSlot(e.target.value)}
              className="w-full sm:w-48 px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Tất cả khung giờ</option>
              <option value="morning">Sáng (&lt; 12h)</option>
              <option value="afternoon">Chiều (12h - 18h)</option>
              <option value="evening">Tối (&gt;= 18h)</option>
            </select>
          </div>
        </div>

        {/* Showtimes List */}
        {isShowtimesLoading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center animate-pulse">
            <p className="text-sm text-slate-500">Đang tìm kiếm các suất chiếu khả dụng...</p>
          </div>
        ) : groupedShowtimes.length > 0 ? (
          <div className="space-y-4">
            {groupedShowtimes.map((cinemaGroup) => (
              <div
                key={cinemaGroup.cinemaId}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4"
              >
                {/* Cinema Header */}
                <div className="border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                    <span className="text-blue-600">🏢</span>
                    {cinemaGroup.cinemaName}
                  </h3>
                </div>

                {/* Showtimes Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                  {cinemaGroup.showtimes.map((showtime) => {
                    const minPrice = getMinPrice(showtime.prices);
                    const startTime = Date.parse(showtime.startsAt);
                    const started = !Number.isFinite(startTime) || startTime <= now;
                    return (
                      <button
                        key={showtime.id}
                        type="button"
                        disabled={started}
                        onClick={() => {
                          const currentTime = Date.now();
                          if (!Number.isFinite(startTime) || startTime <= currentTime) {
                            setNow(currentTime);
                            return;
                          }
                          navigate(`/booking/showtimes/${encodeURIComponent(showtime.id)}/seats`, {
                            state: { screening: {
                              id: showtime.id, title: movie.title, posterUrl: movie.posterUrl,
                              cinemaName: showtime.cinemaName, roomName: showtime.roomName, startsAt: showtime.startsAt,
                            } },
                          });
                        }}
                        className="p-3 rounded-xl border border-slate-200 hover:border-blue-600 hover:bg-blue-50/50 transition text-left group disabled:cursor-not-allowed disabled:opacity-50"
                        data-testid={`showtime-slot-${showtime.id}`}
                      >
                        <div className="font-extrabold text-sm text-slate-900 group-hover:text-blue-600 transition">
                          {formatVietnamTime(showtime.startsAt)}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          ~ {formatVietnamTime(showtime.endsAt)}
                        </div>
                        <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 truncate">
                          {showtime.roomName || 'Phòng chiếu'}
                        </div>
                        <div className="text-xs font-semibold text-emerald-700 mt-1">
                          {minPrice === null ? 'Chưa có giá' : `Từ ${formatVnd(minPrice)}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center shadow-xs">
            <div className="text-3xl mb-2">🎟️</div>
            <h3 className="font-bold text-slate-900 text-base">Chưa có suất chiếu phù hợp</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Không có suất chiếu nào cho ngày <strong>{selectedDate}</strong> tại rạp bạn đã chọn. Vui lòng chuyển sang ngày hoặc cụm rạp khác.
            </p>
          </div>
        )}
      </section>

      {/* Trailer */}
      {(() => {
        const embedUrl = extractYouTubeEmbedUrl(movie.trailerUrl);
        if (isDemoShowcaseVideo(movie.trailerUrl)) return null;
        const modalTitle = `Trailer: ${movie.title}`;
        return (
          <Dialog
            open={showTrailer || (hash === '#trailer' && Boolean(embedUrl))}
            onClose={closeTrailer}
            onCloseAutoFocus={(event) => {
              if (trailerButton.current) {
                event.preventDefault();
                trailerButton.current.focus();
              }
            }}
            className="max-w-3xl bg-slate-900 border-slate-800 text-white p-4 pr-12"
          >
            <DialogHeader className="pb-3 border-b border-slate-800 mb-3">
              <DialogTitle className="text-sm font-bold text-white break-words leading-snug">{modalTitle}</DialogTitle>
              <DialogDescription className="text-xs text-slate-300">
                Trailer được phát qua YouTube.
              </DialogDescription>
            </DialogHeader>
            <div className="aspect-video w-full bg-black rounded-lg overflow-hidden flex items-center justify-center">
              {embedUrl ? (
                <iframe
                  src={embedUrl}
                  title={modalTitle}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : <p>Trailer hiện không khả dụng.</p>}
            </div>
            {embedUrl && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <a href={movie.trailerUrl} target="_blank" rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-sky-300 underline underline-offset-4 focus-visible:outline-2">
                  Mở trên YouTube
                </a>
                <button type="button" onClick={closeTrailer}
                  className="min-h-11 rounded-lg bg-slate-700 px-4 font-semibold hover:bg-slate-600 focus-visible:outline-2">
                  Đóng trailer
                </button>
              </div>
            )}
          </Dialog>
        );
      })()}
    </div>
  );
}

