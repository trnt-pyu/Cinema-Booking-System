import { useEffect } from 'react';
import { EmptyState } from '@/components/common/EmptyState';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatVnd } from '@/lib/format';

const seatTypeConfig = {
  standard: {
    label: 'Ghế thường',
    className: 'border-slate-400 bg-slate-300 text-slate-800 hover:bg-slate-400',
  },
  vip: {
    label: 'Ghế VIP',
    className: 'border-amber-500 bg-amber-100 text-amber-900 hover:bg-amber-200',
  },
  couple: {
    label: 'Ghế đôi',
    className: 'border-pink-500 bg-pink-100 text-pink-900 hover:bg-pink-200',
  },
};

const seatStatusConfig = {
  available: { label: 'Còn trống', className: '' },
  held: {
    label: 'Đang được giữ',
    className: 'cursor-not-allowed border-dashed border-slate-400 bg-slate-200 text-slate-400',
  },
  sold: {
    label: 'Đã bán',
    className: 'cursor-not-allowed border-slate-800 bg-slate-700 text-slate-400 opacity-60',
  },
};

const selectedSeatClassName = 'border-blue-700 bg-blue-600 font-bold text-white shadow-md hover:bg-blue-600';

function getSeatLabel(seat) {
  return `${seat.rowLabel}${seat.seatNumber}`;
}

function getSeatGroups(seats, rowLabel) {
  const rowSeats = seats.filter((seat) => seat.rowLabel === rowLabel);
  const grouped = [];
  const usedIds = new Set();

  for (const seat of rowSeats) {
    if (usedIds.has(seat.seatId)) continue;

    const partner = seat.seatType === 'couple' && seat.couplePairId
      ? seats.find((item) => item.seatId === seat.couplePairId)
      : null;
    const isReciprocalPair = partner
      && partner.seatId !== seat.seatId
      && partner.couplePairId === seat.seatId
      && partner.seatType === 'couple'
      && partner.rowLabel === rowLabel;
    const group = isReciprocalPair ? [seat, partner] : [seat];

    grouped.push(group);
    group.forEach((item) => usedIds.add(item.seatId));
  }

  return grouped;
}

function isValidSeatGroup(group) {
  if (group[0].seatType !== 'couple') return true;

  return group.length === 2
    && group[0].seatId !== group[1].seatId
    && group.every((seat) => seat.seatType === 'couple' && seat.rowLabel === group[0].rowLabel)
    && group[0].couplePairId === group[1].seatId
    && group[1].couplePairId === group[0].seatId;
}

function isSelectableSeatGroup(group) {
  return isValidSeatGroup(group) && group.every((seat) => seat.status === 'available');
}

function getSelectedSeatGroups(seats, selectedSeatIds) {
  const selectedIds = new Set(selectedSeatIds);
  const rows = [...new Set(seats.map((seat) => seat.rowLabel))];

  return rows.flatMap((rowLabel) => getSeatGroups(seats, rowLabel)
    .filter((group) => isSelectableSeatGroup(group) && group.every((seat) => selectedIds.has(seat.seatId))));
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function SeatMap({ seats, selectedSeatIds = [], onSelectionChange }) {
  const rows = [...new Set(seats.map((seat) => seat.rowLabel))];
  const selectedSeatGroups = getSelectedSeatGroups(seats, selectedSeatIds);
  const selectedIds = new Set(selectedSeatGroups.flat().map((seat) => seat.seatId));

  useEffect(() => {
    if (!onSelectionChange) return;

    const selectableSelectedIds = new Set(
      getSelectedSeatGroups(seats, selectedSeatIds).flat().map((seat) => seat.seatId),
    );
    const nextSelectedSeatIds = selectedSeatIds.filter((id) => selectableSelectedIds.has(id));
    if (!sameIds(selectedSeatIds, nextSelectedSeatIds)) {
      onSelectionChange(nextSelectedSeatIds);
    }
  }, [onSelectionChange, seats, selectedSeatIds]);

  function toggleSeat(group) {
    if (!isSelectableSeatGroup(group) || !onSelectionChange) return;

    const groupIds = group.map((seat) => seat.seatId);
    const groupIsSelected = groupIds.every((id) => selectedIds.has(id));
    const nextIds = groupIsSelected
      ? selectedSeatIds.filter((id) => !groupIds.includes(id))
      : [...new Set([...selectedSeatIds, ...groupIds])];
    onSelectionChange(nextIds);
  }

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-4">
        <CardTitle>Sơ đồ ghế</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {seats.length === 0 ? (
          <EmptyState
            className="py-8"
            title="Chưa có sơ đồ ghế"
            description="Hiện chưa có ghế nào để hiển thị."
          />
        ) : (
          <>
            <div className="mx-auto max-w-2xl rounded-t-[50%] border-t-4 border-blue-400 bg-slate-100 px-4 py-3 text-center text-xs font-semibold tracking-[0.2em] text-slate-600">
              MÀN HÌNH
            </div>
            <div className="min-w-0 space-y-4" role="group" aria-label="Sơ đồ ghế theo hàng">
              {rows.map((rowLabel) => (
                <div key={rowLabel} className="grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] items-center gap-2">
                  <span className="text-sm font-semibold text-slate-500" aria-hidden="true">{rowLabel}</span>
                  <div className="min-w-0 overflow-x-auto" aria-label={`Ghế hàng ${rowLabel}`}>
                    <div className="flex w-max min-w-full gap-2">
                      {getSeatGroups(seats, rowLabel).map((group) => {
                        const seat = group[0];
                        const isCouple = seat.seatType === 'couple';
                        const pairIsInvalid = isCouple && !isValidSeatGroup(group);
                        const groupStatus = group.some((item) => item.status === 'sold')
                          ? 'sold'
                          : group.some((item) => item.status === 'held') ? 'held' : seat.status;
                        const isSelected = group.every((item) => selectedIds.has(item.seatId));
                        const disabled = !isSelectableSeatGroup(group) || !onSelectionChange;
                        const accessibleSeatLabels = group.map(getSeatLabel);
                        const accessibleLabel = accessibleSeatLabels.join(', ');
                        const typeLabel = seatTypeConfig[seat.seatType]?.label ?? 'Ghế';
                        const statusLabel = pairIsInvalid
                          ? 'Cặp ghế không hợp lệ'
                          : isSelected ? 'Đã chọn' : seatStatusConfig[groupStatus]?.label ?? groupStatus;
                        const amountVnd = group.reduce((sum, item) => sum + item.amountVnd, 0);
                        const title = groupStatus === 'held'
                          ? 'Đang có người giữ'
                          : pairIsInvalid ? 'Cặp ghế không hợp lệ' : `${typeLabel} · ${formatVnd(amountVnd)}`;

                        return (
                          <button
                            key={seat.seatId}
                            type="button"
                            aria-label={`${typeLabel} ${accessibleLabel}, ${statusLabel}, ${formatVnd(amountVnd)}`}
                            aria-pressed={isSelected}
                            disabled={disabled}
                            title={title}
                            onClick={() => toggleSeat(group)}
                            className={cn(
                              'h-10 w-10 shrink-0 rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2',
                              seatTypeConfig[seat.seatType]?.className ?? seatTypeConfig.standard.className,
                              seatStatusConfig[groupStatus]?.className,
                              isCouple && 'w-20',
                              isSelected && selectedSeatClassName,
                            )}
                          >
                            {isCouple ? accessibleSeatLabels.join('+') : seat.seatNumber}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function SeatMapLegend() {
  const entries = [
    ...Object.values(seatTypeConfig),
    { label: 'Đang chọn', className: selectedSeatClassName },
    seatStatusConfig.held,
    seatStatusConfig.sold,
  ];

  return (
    <div className="flex flex-wrap gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-white p-4" aria-label="Chú thích trạng thái ghế">
      {entries.map((entry) => (
        <span key={entry.label} className="inline-flex items-center gap-2 text-xs text-slate-700">
          <span aria-hidden="true" className={cn('h-4 w-4 rounded border', entry.className)} />
          {entry.label}
        </span>
      ))}
    </div>
  );
}

export function SelectedSeatsSummary({ seats, selectedSeatIds = [] }) {
  const selectedSeats = getSelectedSeatGroups(seats, selectedSeatIds).flat();
  const total = selectedSeats.reduce((sum, seat) => sum + seat.amountVnd, 0);

  return (
    <Card className="h-fit min-w-0">
      <CardHeader>
        <CardTitle>Tóm tắt lựa chọn</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Ghế đã chọn</p>
          <p className="mt-1 text-sm text-slate-800" aria-live="polite">
            {selectedSeats.length ? selectedSeats.map(getSeatLabel).join(', ') : 'Chưa chọn ghế'}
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
