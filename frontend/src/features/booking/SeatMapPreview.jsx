import { useState } from 'react';
import { SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';
import { DEMO_SEATS } from './seatMap.mock.js';

export function SeatMapPreview() {
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">Bản demo · Dữ liệu mẫu</p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Chọn ghế</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          Bản demo giao diện dùng dữ liệu mẫu trên trình duyệt. Chưa gọi API, giữ ghế thật hay tạo đơn đặt vé.
        </p>
      </header>

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-5">
          <SeatMap
            seats={DEMO_SEATS}
            selectedSeatIds={selectedSeatIds}
            onSelectionChange={setSelectedSeatIds}
          />
          <SeatMapLegend />
        </div>
        <SelectedSeatsSummary seats={DEMO_SEATS} selectedSeatIds={selectedSeatIds} />
      </div>
    </section>
  );
}
