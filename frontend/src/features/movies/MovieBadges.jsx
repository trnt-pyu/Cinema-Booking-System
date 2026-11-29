// Huy hiệu phân loại độ tuổi và định dạng chiếu chuẩn theo quy chuẩn điện ảnh Việt Nam

export function AgeRatingBadge({ rating = 'P', size = 'md' }) {
  const code = (rating || 'P').toUpperCase();

  const colorMap = {
    P: 'bg-emerald-700 text-white border-emerald-800',
    K: 'bg-teal-700 text-white border-teal-800',
    T13: 'bg-amber-700 text-white border-amber-800',
    T16: 'bg-orange-700 text-white border-orange-800',
    T18: 'bg-rose-700 text-white border-rose-800',
  };

  const labelMap = {
    P: 'P - Phổ biến mọi lứa tuổi',
    K: 'K - Dưới 13 tuổi xem cùng phụ huynh',
    T13: 'T13 - Khán giả từ 13 tuổi',
    T16: 'T16 - Khán giả từ 16 tuổi',
    T18: 'T18 - Khán giả từ 18 tuổi',
  };

  const sizeClasses = {
    sm: 'text-[10px] px-1.5 py-0.5 rounded font-bold tracking-tight',
    md: 'text-xs px-2 py-0.5 rounded-md font-bold tracking-wide shadow-sm',
    lg: 'text-sm px-2.5 py-1 rounded-lg font-bold tracking-wider shadow',
  };

  const classes = colorMap[code] || 'bg-slate-700 text-white border-slate-800';

  return (
    <span
      className={`inline-flex items-center justify-center border ${sizeClasses[size] || sizeClasses.md} ${classes}`}
      title={labelMap[code] || code}
      data-testid="age-rating-badge"
    >
      {code}
    </span>
  );
}

export function FormatBadge({ format = '2D', size = 'md' }) {
  const fmt = (format || '2D').toUpperCase();

  const colorMap = {
    '2D': 'bg-slate-800/90 text-white border-slate-700',
    '3D': 'bg-blue-600/95 text-white border-blue-500',
    IMAX: 'bg-indigo-700/95 text-indigo-100 border-indigo-500 shadow-sm',
  };

  const sizeClasses = {
    sm: 'text-[10px] px-1.5 py-0.5 rounded font-semibold',
    md: 'text-xs px-2 py-0.5 rounded-md font-semibold tracking-wide',
    lg: 'text-sm px-2.5 py-1 rounded-lg font-bold tracking-wide',
  };

  const classes = colorMap[fmt] || 'bg-slate-800 text-white border-slate-700';

  return (
    <span
      className={`inline-flex items-center justify-center border uppercase backdrop-blur-xs ${sizeClasses[size] || sizeClasses.md} ${classes}`}
      data-testid="format-badge"
    >
      {fmt}
    </span>
  );
}

export function MovieStatusBadge({ status = 'now_showing' }) {
  if (status === 'coming_soon') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200">
        <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-pulse"></span>
        Sắp chiếu
      </span>
    );
  }

  if (status === 'ended') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
        Ngừng chiếu
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
      Đang chiếu
    </span>
  );
}

