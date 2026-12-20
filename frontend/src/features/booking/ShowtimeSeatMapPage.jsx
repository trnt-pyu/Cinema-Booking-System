import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useLocation } from 'react-router';
import { ErrorState } from '@/components/common/ErrorState';
import { EmptyState } from '@/components/common/EmptyState';
import { LoadingState } from '@/components/common/LoadingState';
import { SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';
import { getShowtimeSeats } from './seat-map.api.js';
import { RefreshCw } from 'lucide-react';
import { ScreeningSummary } from './ScreeningSummary.jsx';
import { Button } from '@/components/ui/button';

function ShowtimeSeatMap({ showtimeId }) {
  const previousScreening = useLocation().state?.screening;
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  const { data: snapshot, error, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ['showtime-seats', showtimeId],
    queryFn: ({ signal }) => getShowtimeSeats(showtimeId, signal),
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const seats = snapshot?.seats;
  const screening = snapshot?.screening ?? previousScreening;
  useEffect(() => {
    if (seats?.length === 0) setSelectedSeatIds([]);
  }, [seats]);

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Chọn ghế</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          Trạng thái ghế được cập nhật tự động. Lựa chọn tại đây chưa giữ ghế hoặc tạo đơn đặt vé.
        </p>
        <Link to="/movies" className="text-sm font-semibold text-blue-700 hover:underline">
          Quay lại danh sách phim
        </Link>
      </header>
      <ScreeningSummary screening={screening} showtimeId={showtimeId} />

      {isPending || (isFetching && !seats) ? (
        <LoadingState message="Đang tải sơ đồ ghế..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải sơ đồ ghế"
          message={error.status === 400
            ? 'Mã suất chiếu không hợp lệ.'
            : error.status === 404
            ? 'Suất chiếu không tồn tại hoặc không còn mở bán.'
            : 'Không thể cập nhật trạng thái ghế. Vui lòng thử lại.'}
          onRetry={error.status === 400 ? undefined : () => refetch()}
        />
      ) : seats.length === 0 ? (
        <EmptyState title="Chưa có sơ đồ ghế" description="Hiện chưa có ghế nào để hiển thị." />
      ) : (
        <>
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-slate-600" role="status">
              {isFetching ? 'Đang cập nhật trạng thái ghế...' : 'Sơ đồ ghế đã được cập nhật.'}
            </p>
            <Button type="button" variant="outline" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw aria-hidden="true" className={isFetching ? 'animate-spin' : ''} />
              Làm mới
            </Button>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-5">
              <SeatMap seats={seats} selectedSeatIds={selectedSeatIds} onSelectionChange={setSelectedSeatIds} />
              <SeatMapLegend />
            </div>
            <SelectedSeatsSummary seats={seats} selectedSeatIds={selectedSeatIds} />
          </div>
          {selectedSeatIds.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-blue-900">
                {import.meta.env.MODE === 'cloud-preview' ? 'Cloud Preview: lựa chọn thử, không giữ ghế hoặc tạo đơn.' : 'Lựa chọn này chưa giữ ghế. Bước đặt vé sẽ kiểm tra lại trạng thái và xác nhận giá trên máy chủ.'}
              </p>
              {import.meta.env.MODE !== 'cloud-preview' && <Link
                state={{ screening }}
                to={`/booking/checkout?showtimeId=${encodeURIComponent(showtimeId)}&seatIds=${selectedSeatIds.join(',')}`}
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Tiếp tục đặt vé
              </Link>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ShowtimeSeatMapPage() {
  const { showtimeId } = useParams();
  return <ShowtimeSeatMap key={showtimeId} showtimeId={showtimeId} />;
}
