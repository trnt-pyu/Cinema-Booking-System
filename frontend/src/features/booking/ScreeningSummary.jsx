import { formatVietnamDateTime } from '../../lib/format.js';
import { MoviePoster } from '../movies/MoviePoster.jsx';

export function ScreeningSummary({ screening, showtimeId }) {
  if (!screening || screening.id !== showtimeId) return null;
  return (
    <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-3">
      <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg">
        <MoviePoster compact src={screening.posterUrl} title={screening.title} />
      </div>
      <div className="min-w-0 space-y-1 text-sm text-slate-700 wrap-anywhere">
        <h2 className="text-lg font-bold leading-tight text-slate-900">{screening.title}</h2>
        <p>{[screening.cinemaName, screening.roomName].filter(Boolean).join(' · ')}</p>
        <p className="font-semibold text-blue-800">{formatVietnamDateTime(screening.startsAt)}</p>
      </div>
    </div>
  );
}
