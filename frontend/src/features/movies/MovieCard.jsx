import { useState } from 'react';
import { Link } from 'react-router';
import { AgeRatingBadge, FormatBadge, MovieStatusBadge } from './MovieBadges.jsx';

export function MovieCard({ movie }) {
  const [imgError, setImgError] = useState(false);

  if (!movie) return null;

  const isNowShowing = movie.status === 'now_showing';

  return (
    <article
      className="group flex flex-col bg-white rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-slate-300 transition duration-200 overflow-hidden"
      data-testid={`movie-card-${movie.id}`}
    >
      {/* Poster Container */}
      <div className="relative aspect-2/3 w-full bg-slate-100 overflow-hidden">
        {movie.posterUrl && !imgError ? (
          <img
            src={movie.posterUrl}
            alt={`Poster phim ${movie.title}`}
            width={300}
            height={450}
            decoding="async"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-blue-950 to-indigo-950 text-slate-200 p-4 text-center">
            <span className="text-4xl mb-2" aria-hidden="true">🎬</span>
            <span className="text-xs font-semibold line-clamp-2">{movie.title}</span>
          </div>
        )}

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
          className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center z-20"
          aria-label={`Xem chi tiết phim ${movie.title}`}
        >
          <span className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-lg transform translate-y-2 group-hover:translate-y-0 transition duration-200">
            Xem Chi Tiết
          </span>
        </Link>
      </div>

      {/* Card Content */}
      <div className="flex-1 p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <MovieStatusBadge status={movie.status} />
            {movie.durationMinutes && (
              <span className="text-xs font-medium text-slate-500">
                {movie.durationMinutes} phút
              </span>
            )}
          </div>

          <h3 className="font-bold text-base text-slate-900 line-clamp-1 group-hover:text-blue-600 transition" title={movie.title}>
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
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
          <Link
            to={`/movies/${movie.id}`}
            className="flex-1 text-center py-2 px-3 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
          >
            Thông tin
          </Link>

          {isNowShowing ? (
            <Link
              to={`/movies/${movie.id}#showtimes`}
              className="flex-1 text-center py-2 px-3 rounded-lg bg-blue-700 !text-white text-xs font-semibold hover:bg-blue-800 shadow-xs transition"
            >
              Đặt Vé
            </Link>
          ) : (
            <Link
              to={`/movies/${movie.id}`}
              className="flex-1 text-center py-2 px-3 rounded-lg bg-purple-50 text-purple-700 text-xs font-semibold border border-purple-200 hover:bg-purple-100 transition"
            >
              Xem Trailer
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

