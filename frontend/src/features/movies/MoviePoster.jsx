import { useState } from 'react';

export function MoviePoster({
  src,
  title,
  priority = false,
  compact = false,
  imgClassName = 'w-full h-full object-cover',
}) {
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = Boolean(src) && failedSrc !== src;

  if (showImage) {
    return (
      <img
        src={src}
        alt={`Poster phim ${title}`}
        width={300}
        height={450}
        loading={priority ? undefined : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        onError={() => setFailedSrc(src)}
        className={imgClassName}
      />
    );
  }

  if (compact) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-600 text-sm" aria-hidden="true">
        🎬
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-blue-950 to-indigo-950 text-slate-200 p-4 text-center">
      <span className="text-4xl mb-2" aria-hidden="true">🎬</span>
      <span className="text-xs font-semibold line-clamp-2">{title || 'Chưa có poster'}</span>
    </div>
  );
}
