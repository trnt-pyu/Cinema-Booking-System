import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.jsx';
import { formatVnd } from '../../lib/format.js';

const seatTypeLabels = {
  standard: 'Ghế thường',
  vip: 'Ghế VIP',
  couple: 'Ghế đôi',
};

const seatStatusLabels = {
  available: 'Còn trống',
  held: 'Đang được giữ',
  sold: 'Đã bán',
};

const seatTypeClasses = {
  standard: 'border-slate-400 bg-slate-300 text-slate-800 hover:bg-slate-400',
  vip: 'border-amber-500 bg-amber-100 text-amber-900 hover:bg-amber-200',
  couple: 'col-span-2 border-pink-500 bg-pink-100 text-pink-900 hover:bg-pink-200',
};

const statusClasses = {
  available: '',
  held: 'cursor-not-allowed border-dashed border-slate-400 bg-slate-200 text-slate-400',
  sold: 'cursor-not-allowed border-slate-800 bg-slate-700 text-slate-400 opacity-60',
};

export function SeatMap({ seats, selectedSeatIds = [], onSelectionChange }) {
  const selectedIds = new Set(selectedSeatIds);
  const rows = [...new Set(seats.map((seat) => seat.rowLabel))];

  function toggleSeat(group) {
    if (group.some((seat) => seat.status !== 'available') || !onSelectionChange) return;

    const pairIsSelected = group.every((seat) => selectedIds.has(seat.id));
    const nextIds = pairIsSelected
      ? selectedSeatIds.filter((id) => !group.some((seat) => seat.id === id))
      : [...new Set([...selectedSeatIds, ...group.map((seat) => seat.id)])];
    onSelectionChange(nextIds);
  }

  function getSeatGroups(rowLabel) {
    const rowSeats = seats.filter((seat) => seat.rowLabel === rowLabel);
    const grouped = [];
    const usedIds = new Set();

    for (const seat of rowSeats) {
      if (usedIds.has(seat.id)) continue;
      const pair = seat.seatType === 'couple' && seat.couplePairId
        ? seats.filter((item) => item.couplePairId === seat.couplePairId && item.rowLabel === rowLabel)
        : [seat];
      grouped.push(pair);
      pair.forEach((item) => usedIds.add(item.id));
    }

    return grouped;
  }

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-4">
        <CardTitle>Sơ đồ ghế</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="mx-auto max-w-2xl rounded-t-[50%] border-t-4 border-blue-400 bg-slate-100 px-4 py-3 text-center text-xs font-semibold tracking-[0.2em] text-slate-600">
          MÀN HÌNH
        </div>
        <div className="min-w-0 space-y-4" aria-label="Sơ đồ ghế theo hàng">
          {rows.map((rowLabel) => (
            <div key={rowLabel} className="grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] items-center gap-2">
              <span className="text-sm font-semibold text-slate-500" aria-hidden="true">{rowLabel}</span>
              <div className="grid min-w-0 grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-10">
                {getSeatGroups(rowLabel).map((group) => {
                  const seat = group[0];
                  const isSelected = group.every((item) => selectedIds.has(item.id));
                  const isCouple = seat.seatType === 'couple';
                  const pairSeats = seat.couplePairId
                    ? seats.filter((item) => item.couplePairId === seat.couplePairId)
                    : [];
                  const pairIsInvalid = isCouple
                    && (!seat.couplePairId
                      || group.length !== 2
                      || pairSeats.length !== 2
                      || pairSeats.some((item) => item.seatType !== 'couple' || item.rowLabel !== rowLabel));
                  const groupStatus = group.some((item) => item.status === 'sold')
                    ? 'sold'
                    : group.some((item) => item.status === 'held') ? 'held' : seat.status;
                  const disabled = groupStatus !== 'available' || pairIsInvalid || !onSelectionChange;
                  const seatNumbers = group.map((item) => item.id).join(', ');
                  const typeLabel = seatTypeLabels[seat.seatType] ?? 'Ghế';
                  const statusLabel = pairIsInvalid
                    ? 'Cặp ghế không hợp lệ'
                    : isSelected ? 'Đã chọn' : seatStatusLabels[groupStatus] ?? groupStatus;
                  const price = group.reduce((sum, item) => sum + item.priceVnd, 0);
                  const accessibleLabel = `${typeLabel} ${seatNumbers}, ${statusLabel}, ${formatVnd(price)}`;

                  return (
                    <button
                      key={seat.couplePairId ?? seat.id}
                      type="button"
                      aria-label={accessibleLabel}
                      aria-pressed={isSelected}
                      disabled={disabled}
                      title={groupStatus === 'held' ? 'Đang có người giữ' : pairIsInvalid ? 'Cặp ghế không hợp lệ' : `${typeLabel} · ${formatVnd(price)}`}
                      onClick={() => toggleSeat(group)}
                      className={`h-10 min-w-0 rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${seatTypeClasses[seat.seatType] ?? seatTypeClasses.standard} ${statusClasses[groupStatus] ?? ''} ${isSelected ? 'border-blue-700! bg-blue-600! font-bold! text-white! shadow-md' : ''}`}
                    >
                      {isCouple ? group.map((item) => item.id).join('+') : seat.seatNumber ?? seat.id}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function SeatMapLegend() {
  const entries = [
    { label: 'Ghế thường', className: 'border-slate-400 bg-slate-300' },
    { label: 'Ghế VIP', className: 'border-amber-500 bg-amber-100' },
    { label: 'Ghế đôi', className: 'border-pink-500 bg-pink-100' },
    { label: 'Đang chọn', className: 'border-blue-700 bg-blue-600' },
    { label: 'Đang giữ', className: 'border-dashed border-slate-400 bg-slate-200' },
    { label: 'Đã bán', className: 'border-slate-800 bg-slate-700' },
  ];

  return (
    <div className="flex flex-wrap gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-white p-4" aria-label="Chú thích trạng thái ghế">
      {entries.map((entry) => (
        <span key={entry.label} className="inline-flex items-center gap-2 text-xs text-slate-700">
          <span aria-hidden="true" className={`h-4 w-4 rounded border ${entry.className}`} />
          {entry.label}
        </span>
      ))}
    </div>
  );
}

export function SelectedSeatsSummary({ seats, selectedSeatIds = [] }) {
  const selectedSeats = seats.filter((seat) => selectedSeatIds.includes(seat.id));
  const total = selectedSeats.reduce((sum, seat) => sum + seat.priceVnd, 0);

  return (
    <Card className="h-fit min-w-0">
      <CardHeader>
        <CardTitle>Tóm tắt lựa chọn</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Ghế đã chọn</p>
          <p className="mt-1 text-sm text-slate-800" aria-live="polite">
            {selectedSeats.length ? selectedSeats.map((seat) => seat.id).join(', ') : 'Chưa chọn ghế'}
          </p>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 pt-4">
          <span className="text-sm font-medium text-slate-700">Tổng tiền</span>
          <output className="text-lg font-bold text-blue-700" aria-label={`Tổng tiền ${formatVnd(total)}`}>
            {formatVnd(total)}
          </output>
        </div>
        <p className="text-xs leading-5 text-slate-500">Tạm tính theo giá ghế mẫu. Giá cuối cùng được xác nhận ở bước đặt vé.</p>
      </CardContent>
    </Card>
  );
}
