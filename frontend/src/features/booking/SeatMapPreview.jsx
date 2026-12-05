import { useState } from 'react';
import { Link } from 'react-router';
import { SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';
import { DEMO_SEATS } from './seatMap.mock.js';

export function SeatMapPreview() {
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">Bản xem trước</p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Sơ đồ ghế mẫu</h1>
        <p className="text-sm text-slate-600">Dữ liệu minh họa; lựa chọn tại đây không giữ ghế hoặc tạo đơn đặt vé.</p>
        <Link to="/movies" className="text-sm font-semibold text-blue-700 hover:underline">
          Chọn phim và suất chiếu
        </Link>
      </header>
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-5">
          <SeatMap seats={DEMO_SEATS} selectedSeatIds={selectedSeatIds} onSelectionChange={setSelectedSeatIds} />
          <SeatMapLegend />
        </div>
        <SelectedSeatsSummary seats={DEMO_SEATS} selectedSeatIds={selectedSeatIds} />
      </div>
    </section>
  );
}
