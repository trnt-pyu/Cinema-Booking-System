import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { searchMovies } from './movie.api.js';
import { AgeRatingBadge, FormatBadge } from './MovieBadges.jsx';
import { MoviePoster } from './MoviePoster.jsx';

export function MovieSearchBar({ placeholder = 'Tìm kiếm phim theo tên, diễn viên, thể loại...', className = '', onSearch }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef(null);
  const optionRefs = useRef([]);
  const navigate = useNavigate();

  // Debounce 300ms
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearchError(null);
      setIsLoading(false);
      setIsOpen(false);
      return undefined;
    }

    setIsLoading(true);
    const timer = setTimeout(async () => {
      try {
        setSearchError(null);
        const res = await searchMovies(trimmed, 5);
        setResults(res?.data || []);
        setActiveIndex(-1);
        setIsOpen(true);
      } catch (err) {
        setResults([]);
        setActiveIndex(-1);
        setSearchError(err?.message || 'Không thể tìm kiếm phim lúc này. Vui lòng thử lại.');
        setIsOpen(true);
      } finally {
        setIsLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0) optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectMovie = (id) => {
    setIsOpen(false);
    setQuery('');
    navigate(`/movies/${id}`);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      setIsOpen(false);
      if (typeof onSearch === 'function') {
        onSearch(trimmed);
      } else {
        navigate(`/movies?search=${encodeURIComponent(trimmed)}`);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`} data-testid="movie-search-bar">
      <form onSubmit={handleSubmit} className="relative flex items-center">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              setActiveIndex(-1);
            } else if (e.key === 'ArrowDown' && results.length > 0) {
              e.preventDefault();
              setIsOpen(true);
              setActiveIndex((prev) => isOpen ? (prev + 1) % results.length : 0);
            } else if (e.key === 'ArrowUp' && results.length > 0) {
              e.preventDefault();
              setIsOpen(true);
              setActiveIndex((prev) => !isOpen || prev <= 0 ? results.length - 1 : prev - 1);
            } else if (e.key === 'Enter' && isOpen && activeIndex >= 0 && results[activeIndex]) {
              e.preventDefault();
              handleSelectMovie(results[activeIndex].id);
            }
          }}
          placeholder={placeholder}
          role="combobox"
          aria-label="Tìm kiếm phim"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={isOpen && results.length > 0 ? 'movie-search-listbox' : undefined}
          aria-activedescendant={isOpen && activeIndex >= 0 && results[activeIndex] ? `movie-option-${results[activeIndex].id}` : undefined}
          className="w-full pl-11 pr-10 py-3 bg-white text-slate-900 placeholder-slate-400 text-sm rounded-xl border border-slate-300 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-600 transition"
        />

        {/* Search Icon */}
        <div className="absolute left-3.5 top-3.5 text-slate-400 pointer-events-none">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>

        {/* Loading Spinner or Clear Button */}
        <div className="absolute right-3 top-3 flex items-center">
          {isLoading ? (
            <svg className="w-4 h-4 text-blue-600 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          ) : query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
                setIsOpen(false);
              }}
              className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              aria-label="Xóa từ khóa"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          ) : null}
        </div>
      </form>

      {/* Autocomplete Dropdown */}
      {isOpen && (
        <div className="absolute left-0 right-0 mt-2 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-50 animate-in fade-in duration-150">
          {results.length > 0 ? (
            <div className="py-2 divide-y divide-slate-100">
              <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                Gợi ý phim ({results.length})
              </div>
              <ul id="movie-search-listbox" className="max-h-80 overflow-y-auto" role="listbox">
                {results.map((movie, idx) => (
                  <li
                    key={movie.id}
                    ref={(node) => { optionRefs.current[idx] = node; }}
                    id={`movie-option-${movie.id}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={idx === activeIndex}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectMovie(movie.id)}
                    className={`w-full text-left px-3 py-2.5 flex items-center gap-3 hover:bg-slate-50 transition group cursor-pointer ${
                      idx === activeIndex ? 'bg-blue-50' : ''
                    }`}
                  >
                    {/* Thumbnail Poster */}
                    <div className="w-12 h-16 rounded-md overflow-hidden bg-slate-200 shrink-0 border border-slate-200">
                      <MoviePoster
                        src={movie.posterUrl}
                        title={movie.title}
                        compact
                        imgClassName="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                      />
                    </div>

                    {/* Movie Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 group-hover:text-blue-600 truncate transition">
                          {movie.title}
                        </span>
                        <AgeRatingBadge rating={movie.rating} size="sm" />
                        <FormatBadge format={movie.format} size="sm" />
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-xs text-slate-500">
                        {movie.durationMinutes && <span>{movie.durationMinutes} phút</span>}
                        {movie.genre && (
                          <>
                            <span>•</span>
                            <span className="truncate">{movie.genre}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Arrow */}
                    <svg className="w-4 h-4 text-slate-400 group-hover:text-blue-600 transition shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </li>
                ))}
              </ul>
              <div className="p-2 bg-slate-50 text-center">
                <button
                  type="button"
                  onClick={handleSubmit}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 transition"
                >
                  Xem tất cả kết quả cho &quot;{query}&quot; →
                </button>
              </div>
            </div>
          ) : searchError ? (
            <div role="alert" className="py-5 px-4 text-center">
              <p className="text-sm font-medium text-rose-700">{searchError}</p>
            </div>
          ) : query.trim() && !isLoading ? (
            <div className="py-6 px-4 text-center">
              <p className="text-sm text-slate-600">Không tìm thấy phim phù hợp với từ khóa &quot;{query}&quot;</p>
              <p className="text-xs text-slate-600 mt-1">Thử tìm kiếm với tên phim khác hoặc xem toàn bộ danh mục</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

