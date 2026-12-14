import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getCinemas, getMovies } from '../movies/movie.api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { getRevenueReport, getOccupancyReport } from './admin.api.js';
import { formatVnd, formatVietnamTime, formatVietnamDate } from '../../lib/format.js';
import { EmptyState } from '@/components/common/EmptyState.jsx';
import { Button } from '@/components/ui/button.jsx';

function vietnamDate(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function AdminReportsPage() {
  const { user } = useAuth() || {};
  const context = useOutletContext() || {};
  const currentRole = context.currentRole || 'admin';
  const assignedCinemaIds = context.assignedCinemaIds || (context.assignedCinemaId ? [context.assignedCinemaId] : []);
  const scopeKey = assignedCinemaIds.join(',');
  const userKey = user?.id || user?.userId || '';
  const isManager = currentRole === 'manager';

  // Filters State (không hardcode cinemaId; Manager lấy từ JWT scope trên server)
  const [localCinema, setLocalCinema] = useState('');
  const sharedScope = isManager && context.selectCinema;
  const selectedCinemaId = sharedScope ? context.assignedCinemaId || '' : localCinema;
  const setSelectedCinemaId = id => sharedScope ? context.selectCinema(id || 'all') : setLocalCinema(id);
  const effectiveCinemaId = isManager && !assignedCinemaIds.includes(selectedCinemaId) ? '' : selectedCinemaId;
  const managerMissingScope = isManager && assignedCinemaIds.length === 0;
  const [selectedMovieId, setSelectedMovieId] = useState('');
  const [startDate, setStartDate] = useState(() => vietnamDate(new Date(Date.now() - 6 * 86400000)));
  const [endDate, setEndDate] = useState(() => vietnamDate(new Date()));
  const [activeTab, setActiveTab] = useState('revenue'); // 'revenue' | 'occupancy'
  const [hasMounted, setHasMounted] = useState(false);
  const datesValid = !startDate || !endDate || startDate <= endDate;

  useEffect(() => {
    setHasMounted(true);
  }, []);

  // Query Cinemas & Movies
  const { data: cinemas = [] } = useQuery({
    queryKey: ['cinemas'],
    queryFn: getCinemas,
  });

  const { data: movies = [] } = useQuery({
    queryKey: ['admin-movies-list'],
    queryFn: async () => {
      const res = await getMovies({ limit: 50 });
      return res?.data || [];
    },
  });

  // Query Revenue Report
  const {
    data: revenueData,
    isLoading: isRevLoading,
    isError: revenueFailed,
    error: revenueError,
    refetch: refetchRevenue,
  } = useQuery({
    queryKey: ['report-revenue', userKey, scopeKey, effectiveCinemaId, selectedMovieId, startDate, endDate, currentRole],
    enabled: datesValid && !managerMissingScope,
    refetchInterval: 30000,
    refetchOnMount: 'always',
    queryFn: () =>
      getRevenueReport(
        {
          cinemaId: effectiveCinemaId || undefined,
          movieId: selectedMovieId || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        },
        currentRole
      ),
  });

  // Query Occupancy Report
  const {
    data: occupancyData,
    isLoading: isOccLoading,
    isError: occupancyFailed,
    error: occupancyError,
    refetch: refetchOccupancy,
  } = useQuery({
    queryKey: ['report-occupancy', userKey, scopeKey, effectiveCinemaId, selectedMovieId, startDate, endDate, currentRole],
    enabled: datesValid && !managerMissingScope,
    refetchInterval: 30000,
    refetchOnMount: 'always',
    queryFn: () =>
      getOccupancyReport({
        cinemaId: effectiveCinemaId || undefined,
        movieId: selectedMovieId || undefined,
        fromDate: startDate || undefined,
        toDate: endDate || undefined,
      }),
  });

  const revSummary = datesValid && !revenueFailed ? revenueData?.summary : null;
  const occSummary = datesValid && !occupancyFailed ? occupancyData?.summary : null;
  const byMovie = datesValid ? (revenueData?.byMovie || []) : [];
  const byCinema = datesValid ? (revenueData?.byCinema || []) : [];
  const byDate = datesValid ? (revenueData?.byDate || []) : [];
  const showtimeList = datesValid ? (occupancyData?.byShowtime || occupancyData?.showtimes || []) : [];
  const occupancyByCinema = datesValid ? (occupancyData?.byCinema || []) : [];

  const maxMovieRevenue = Math.max(...byMovie.map((m) => m.totalRevenueVnd || 0), 1);

  if (managerMissingScope) return <EmptyState title="Chưa được phân công rạp" description="Chưa được phân công rạp để xem báo cáo." />;

  return (
    <div className="space-y-6" data-testid="admin-reports-page">
      {!datesValid && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
          Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.
        </div>
      )}
      {(revenueFailed || occupancyFailed) && (
        <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <div>
            Không lấy được số liệu báo cáo từ API thật.
            {revenueFailed && <span> Doanh thu: {revenueError?.message}.</span>}
            {occupancyFailed && <span> Lấp đầy: {occupancyError?.message}.</span>}
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => {
              if (revenueFailed) refetchRevenue();
              if (occupancyFailed) refetchOccupancy();
            }}
          >
            Thử lại
          </Button>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-emerald-50 text-emerald-600 text-lg">📈</span>
            <h2 className="text-xl font-bold text-slate-900">Báo Cáo Thống Kê & Doanh Thu</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Doanh thu và vé bán tính theo ngày tạo đơn đã xác nhận, gồm cả bắp nước trong tổng tiền. Lấp đầy tính theo ngày chiếu. Giờ Việt Nam (UTC+7).
          </p>
        </div>

        {currentRole === 'manager' && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-1.5">
            <span>🔒</span>
            <span>Chế độ Manager: Chỉ xem dữ liệu cụm rạp được phân công</span>
          </div>
        )}
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <label htmlFor="report-filter-cinema" className="block font-semibold text-slate-700 mb-1">Cụm Rạp</label>
          <select
            id="report-filter-cinema"
            value={effectiveCinemaId}
            onChange={(e) => setSelectedCinemaId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 disabled:bg-slate-100 disabled:cursor-not-allowed"
          >
            <option value="">{isManager ? 'Tất cả rạp được phân công' : 'Toàn bộ hệ thống rạp'}</option>
            {(isManager ? assignedCinemaIds : cinemas.map((c) => c.id)).map((id) => (
              <option key={id} value={id}>{cinemas.find((c) => c.id === id)?.name || id}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="report-filter-movie" className="block font-semibold text-slate-700 mb-1">Bộ Phim</label>
          <select
            id="report-filter-movie"
            value={selectedMovieId}
            onChange={(e) => setSelectedMovieId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          >
            <option value="">Tất cả các phim</option>
            {movies.map((m) => (
              <option key={m.id} value={m.id}>{m.title}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="report-filter-start-date" className="block font-semibold text-slate-700 mb-1">Từ ngày</label>
          <input
            id="report-filter-start-date"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="report-filter-end-date" className="block font-semibold text-slate-700 mb-1">Đến ngày</label>
          <input
            id="report-filter-end-date"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
          />
        </div>
      </div>

      {(isRevLoading || isOccLoading) && <p role="status">Đang tải số liệu…</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="report-kpi-cards">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Tổng Doanh Thu</span>
            <div className="text-xl sm:text-2xl font-black text-blue-600 mt-1">
              {revSummary ? formatVnd(revSummary.totalRevenueVnd) : '—'}
            </div>
            <span className="text-[11px] text-emerald-700 font-semibold mt-1 block">Theo ngày tạo đơn</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-2xl font-bold">
            💵
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Số Vé Đã Bán</span>
            <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
              {revSummary?.ticketsSold ?? '—'} <span className="text-sm font-normal text-slate-600">vé</span>
            </div>
            <span className="text-[11px] text-slate-600 mt-1 block">Trong phạm vi đã chọn</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-2xl font-bold">
            🎟️
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Đơn Hàng Thành Công</span>
            <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
              {revSummary?.confirmedBookings ?? '—'} <span className="text-sm font-normal text-slate-600">đơn</span>
            </div>
            <span className="text-[11px] text-emerald-700 font-semibold mt-1 block">Đã xác nhận</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center text-2xl font-bold">
            📋
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Tỷ Lệ Lấp Đầy Ghế</span>
            <div className="text-xl sm:text-2xl font-black text-emerald-700 mt-1">
              {occSummary?.totalSeats ? occSummary.occupancyRatePercent + '%' : '—'}
            </div>
            <span className="text-[11px] text-slate-600 mt-1 block">{occSummary ? occSummary.bookedSeats + '/' + occSummary.totalSeats + ' ghế' : ''}</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-2xl font-bold">
            📊
          </div>
        </div>
      </div>

      {/* Tabs Switcher: Doanh Thu vs Tỷ Lệ Lấp Đầy */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2" role="tablist" aria-label="Loại báo cáo">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'revenue'}
          onClick={() => setActiveTab('revenue')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            activeTab === 'revenue'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          💰 Phân Tích Doanh Thu Phim & Cụm Rạp
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'occupancy'}
          onClick={() => setActiveTab('occupancy')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            activeTab === 'occupancy'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          💺 Tỷ Lệ Lấp Đầy Theo Suất Chiếu
        </button>
      </div>

      {/* TAB 1: DOANH THU */}
      {datesValid && !revenueFailed && activeTab === 'revenue' && (
        <div className="space-y-6">
          {/* Revenue by Movie with Visual Progress Bar */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <span>🎬</span> Doanh Thu Đóng Góp Theo Bộ Phim
            </h3>
            {isRevLoading ? (
              <p className="text-xs text-slate-600">Đang tải biểu đồ doanh thu...</p>
            ) : byMovie.length === 0 ? (
              <p className="text-xs text-slate-600">Không có dữ liệu trong khoảng thời gian đã chọn.</p>
            ) : (
              <div className="space-y-5">
                {hasMounted && (
                  <div className="h-64 w-full min-w-0" data-testid="revenue-movie-chart">
                    <ResponsiveContainer width="100%" height={240} initialDimension={{ width: 520, height: 240 }}>
                      <BarChart data={byMovie} margin={{ top: 8, right: 16, left: 16, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="movieTitle" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => formatVnd(Number(val || 0))} />
                        <Bar dataKey="totalRevenueVnd" name="Doanh thu" fill="#2563eb" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                <div className="space-y-3">
                  {byMovie.map((item) => {
                    const percent = Math.min(100, Math.round((item.totalRevenueVnd / maxMovieRevenue) * 100));
                    return (
                      <div key={item.movieId || item.movieTitle} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span className="font-bold text-slate-800">{item.movieTitle}</span>
                          <span className="text-blue-600 font-bold">{formatVnd(item.totalRevenueVnd)} ({item.ticketsSold} vé)</span>
                        </div>
                        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-500"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Revenue by Date Chart */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <span>📅</span> Xu Hướng Doanh Thu Theo Ngày
            </h3>
            {isRevLoading ? (
              <p className="text-xs text-slate-600">Đang tải xu hướng theo ngày...</p>
            ) : byDate.length === 0 ? (
              <p className="text-xs text-slate-600">Chưa có doanh thu theo ngày trong khoảng đã chọn.</p>
            ) : hasMounted ? (
              <div className="h-60 w-full min-w-0" data-testid="revenue-date-chart">
                <ResponsiveContainer width="100%" height={220} initialDimension={{ width: 520, height: 220 }}>
                  <AreaChart data={byDate} margin={{ top: 8, right: 16, left: 16, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => formatVnd(Number(val || 0))} />
                    <Area type="monotone" dataKey="totalRevenueVnd" name="Doanh thu" stroke="#4f46e5" fill="#c7d2fe" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : null}
          </div>

          {/* Revenue by Cinema */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 font-bold text-sm text-slate-900">
              🏢 Doanh Thu Theo Từng Cụm Rạp
            </div>
            {byCinema.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="Chưa có doanh thu theo cụm rạp"
                  description="Không có đơn xác nhận nào trong khoảng thời gian và phạm vi đã chọn."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Tên Cụm Rạp</th>
                      <th className="py-3 px-4">Số Vé Bán Ra</th>
                      <th className="py-3 px-4">Đơn Hàng</th>
                      <th className="py-3 px-4 text-right">Tổng Doanh Thu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                    {byCinema.map((cinema) => (
                      <tr key={cinema.cinemaId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-bold text-slate-900">{cinema.cinemaName}</td>
                        <td className="py-3 px-4">{cinema.ticketsSold} vé</td>
                        <td className="py-3 px-4">{cinema.confirmedBookings} đơn</td>
                        <td className="py-3 px-4 text-right font-bold text-blue-600">{formatVnd(cinema.totalRevenueVnd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TỶ LỆ LẤP ĐẦY */}
      {datesValid && !occupancyFailed && activeTab === 'occupancy' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 font-bold text-sm text-slate-900 flex items-center justify-between">
            <span>💺 Tỷ Lệ Lấp Đầy Ghế Theo Từng Suất Chiếu</span>
            <span className="text-xs text-slate-600 font-normal">Xếp theo thứ tự suất chiếu</span>
          </div>
          {isOccLoading ? (
            <div className="p-8 text-center text-xs text-slate-500">Đang tính toán tỷ lệ lấp đầy...</div>
          ) : showtimeList.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Không có dữ liệu suất chiếu.</div>
          ) : (
            <div className="space-y-4">
              {hasMounted && occupancyByCinema.length > 0 && (
                <div className="p-4 border-b border-slate-100">
                  <div className="h-56 w-full min-w-0" data-testid="occupancy-cinema-chart">
                    <ResponsiveContainer width="100%" height={200} initialDimension={{ width: 520, height: 200 }}>
                      <BarChart data={occupancyByCinema} margin={{ top: 8, right: 16, left: 16, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="cinemaName" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => `${val}%`} />
                        <Bar dataKey="occupancyRatePercent" name="Tỷ lệ lấp đầy (%)" fill="#059669" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Phim & Khung Giờ</th>
                    <th className="py-3 px-4">Rạp & Phòng</th>
                    <th className="py-3 px-4">Ghế Bán / Tổng Ghế</th>
                    <th className="py-3 px-4">Thanh Đo %</th>
                    <th className="py-3 px-4 text-right">Tỷ Lệ Lấp Đầy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                  {showtimeList.map((st) => {
                    const rate = Number(st.occupancyRatePercent || 0);
                    const colorClass = rate >= 75 ? 'bg-emerald-500' : rate >= 40 ? 'bg-blue-500' : 'bg-amber-500';

                    return (
                      <tr key={st.showtimeId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{st.movieTitle}</div>
                          <div className="text-[11px] text-slate-600">
                            {formatVietnamTime(st.startsAt)} · {formatVietnamDate(st.startsAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div>{st.cinemaName}</div>
                          <div className="text-[11px] text-slate-500">{st.roomName}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {st.bookedSeats} / {st.totalSeats} ghế
                        </td>
                        <td className="py-3 px-4 w-48">
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className={`h-full ${colorClass} rounded-full`} style={{ width: `${Math.min(100, rate)}%` }} />
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold whitespace-nowrap">
                          <span className={rate >= 75 ? 'text-emerald-700' : rate >= 40 ? 'text-blue-700' : 'text-amber-700'}>
                            {rate}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

