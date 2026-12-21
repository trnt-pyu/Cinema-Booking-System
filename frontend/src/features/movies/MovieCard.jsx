import { Link } from 'react-router';
import { AgeRatingBadge, FormatBadge, MovieStatusBadge } from './MovieBadges.jsx';
import { MoviePoster } from './MoviePoster.jsx';
import { extractYouTubeEmbedUrl, isDemoShowcaseVideo } from './movie-media.js';

export function MovieCard({ movie }) {
  if (!movie) return null;

  const isNowShowing = movie.status === 'now_showing';

  return (
    <article
      className="group flex min-w-0 flex-col bg-white rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-slate-300 transition duration-200 overflow-hidden"
      data-testid={`movie-card-${movie.id}`}
    >
      {/* Poster Container */}
      <div className="relative aspect-2/3 w-full bg-slate-100 overflow-hidden">
        <MoviePoster
          src={movie.posterUrl}
          title={movie.title}
          imgClassName="w-full h-full object-cover group-hover:scale-105 transition duration-300"
        />

        {/* Badges Overlay */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
          <AgeRatingBadge rating={movie.rating} size="sm" />
        </div>

        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
          <FormatBadge format={movie.format} size="sm" />
        </div>

        {/* Hover Quick Overlay */}
        <Link
          to={`/movies/${movie.id}`}
          className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 flex items-center justify-center z-20"
          aria-label={`Xem chi tiết phim ${movie.title}`}
        >
          <span className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-lg transform translate-y-2 group-hover:translate-y-0 transition duration-200">
            Xem Chi Tiết
          </span>
        </Link>
      </div>

      {/* Card Content */}
      <div className="flex-1 p-2.5 sm:p-4 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
            <MovieStatusBadge status={movie.status} />
            {movie.durationMinutes && (
              <span className="text-xs font-medium text-slate-500">
                {movie.durationMinutes} phút
              </span>
            )}
          </div>

          <h3 className="font-bold text-sm sm:text-base text-slate-900 line-clamp-2 break-words group-hover:text-blue-600 transition" title={movie.title}>
            <Link to={`/movies/${movie.id}`}>
              {movie.title}
            </Link>
          </h3>

          {movie.genre && (
            <p className="mt-1 text-xs text-slate-500 line-clamp-1" title={movie.genre}>
              {movie.genre}
            </p>
          )}

          {movie.releaseDate && (
            <p className="mt-1 text-[11px] text-slate-600">
              Khởi chiếu: {movie.releaseDate}
            </p>
          )}
        </div>

        {/* Action Button */}
        <div className="mt-3 pt-3 border-t border-slate-100 grid gap-2 sm:grid-cols-2">
          <Link
            to={`/movies/${movie.id}`}
            className="flex-1 text-center py-2.5 px-1 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
          >
            Thông tin
          </Link>

          {isNowShowing ? (
            <Link
              to={`/movies/${movie.id}#showtimes`}
              className="flex-1 text-center py-2.5 px-1 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 shadow-xs transition"
            >
              {import.meta.env.MODE === 'cloud-preview' ? 'Xem lịch chiếu' : 'Đặt Vé'}
            </Link>
          ) : extractYouTubeEmbedUrl(movie.trailerUrl) && !isDemoShowcaseVideo(movie.trailerUrl) && (
            <Link
              to={`/movies/${movie.id}#trailer`}
              className="flex-1 text-center py-2.5 px-1 rounded-lg bg-purple-50 text-purple-700 text-xs font-semibold border border-purple-200 hover:bg-purple-100 transition"
            >
              Xem Trailer
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

