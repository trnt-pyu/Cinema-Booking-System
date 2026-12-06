export function MovieFilters({
  filters,
  onChange,
  cinemas = [],
  genres = ['Hành động', 'Tâm lý', 'Khoa học viễn tưởng', 'Hoạt hình', 'Gia đình', 'Hài hước'],
}) {
  const { status = '', genre = '', format = '', cinemaId = '', date = '', timeSlot = '' } = filters;

  const hasActiveFilters = Boolean(status || genre || format || cinemaId || date || timeSlot);

  const handleStatusChange = (newStatus) => {
    onChange({ ...filters, status: newStatus, page: 1 });
  };

  const handleClearFilters = () => {
    onChange({ status: '', genre: '', format: '', cinemaId: '', date: '', timeSlot: '', search: '', page: 1 });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4" data-testid="movie-filters">
      {/* Status Switcher Tabs */}
      <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-slate-100">
        <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={status === ''}
            onClick={() => handleStatusChange('')}
            className={`px-3 py-1.5 rounded-lg transition ${
              status === '' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tất Cả Phim
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={status === 'now_showing'}
            onClick={() => handleStatusChange('now_showing')}
            className={`px-3 py-1.5 rounded-lg transition ${
              status === 'now_showing' ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            🎬 Đang Chiếu
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={status === 'coming_soon'}
            onClick={() => handleStatusChange('coming_soon')}
            className={`px-3 py-1.5 rounded-lg transition ${
              status === 'coming_soon' ? 'bg-white text-purple-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ✨ Sắp Chiếu
          </button>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleClearFilters}
            className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 transition"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
            Xóa bộ lọc
          </button>
        )}
      </div>

      {/* Dropdown Filters Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {/* Genre Filter */}
        <div>
          <label htmlFor="filter-genre" className="block font-semibold text-slate-700 mb-1">
            Thể loại
          </label>
          <select
            id="filter-genre"
            value={genre}
            onChange={(e) => onChange({ ...filters, genre: e.target.value, page: 1 })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">Tất cả thể loại</option>
            {genres.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        {/* Format Filter */}
        <div>
          <label htmlFor="filter-format" className="block font-semibold text-slate-700 mb-1">
            Định dạng
          </label>
          <select
            id="filter-format"
            value={format}
            onChange={(e) => onChange({ ...filters, format: e.target.value, page: 1 })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">Tất cả định dạng</option>
            <option value="2D">2D Digital</option>
            <option value="3D">3D Digital</option>
            <option value="IMAX">IMAX Laser</option>
          </select>
        </div>

        {/* Cinema Filter */}
        <div>
          <label htmlFor="filter-cinema" className="block font-semibold text-slate-700 mb-1">
            Cụm rạp
          </label>
          <select
            id="filter-cinema"
            value={cinemaId}
            onChange={(e) => onChange({ ...filters, cinemaId: e.target.value, page: 1 })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">Tất cả rạp</option>
            {cinemas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Date Filter */}
        <div>
          <label htmlFor="filter-date" className="block font-semibold text-slate-700 mb-1">
            Ngày chiếu
          </label>
          <input
            type="date"
            id="filter-date"
            value={date}
            onChange={(e) => onChange({ ...filters, date: e.target.value, page: 1 })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        {/* Time Slot Filter */}
        <div>
          <label htmlFor="filter-time-slot" className="block font-semibold text-slate-700 mb-1">
            Khung giờ
          </label>
          <select
            id="filter-time-slot"
            value={timeSlot}
            onChange={(e) => onChange({ ...filters, timeSlot: e.target.value, page: 1 })}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">Tất cả khung giờ</option>
            <option value="morning">Sáng (&lt; 12h)</option>
            <option value="afternoon">Chiều (12h - 18h)</option>
            <option value="evening">Tối (&gt;= 18h)</option>
          </select>
        </div>
      </div>
    </div>
  );
}

