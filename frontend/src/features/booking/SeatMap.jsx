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
const missingPriceClassName = 'cursor-not-allowed border-dashed border-slate-400 bg-slate-100 text-slate-500';

function getSeatLabel(seat) {
  return `${seat.rowLabel}${seat.seatNumber}`;
}

export function hasValidPrice(seat) {
  return typeof seat.amountVnd === 'number'
    && Number.isSafeInteger(seat.amountVnd)
    && seat.amountVnd >= 0;
}

function getSeatGroup(seat, seatsById) {
  if (seat.seatType !== 'couple') return [seat];

  const partner = seatsById.get(seat.couplePairId);
  if (
    !partner
    || partner.seatId === seat.seatId
    || partner.seatType !== 'couple'
    || partner.couplePairId !== seat.seatId
  ) {
    return null;
  }
  return [seat, partner].sort((left, right) => (
    left.rowLabel.localeCompare(right.rowLabel) || left.seatNumber - right.seatNumber
  ));
}

function isSelectableSeatGroup(group) {
  return group !== null && group.every((seat) => seat.status === 'available' && hasValidPrice(seat));
}

function getSelectedSeatGroups(seats, selectedSeatIds) {
  const seatsById = new Map(seats.map((seat) => [seat.seatId, seat]));
  const selectedIds = new Set(selectedSeatIds);
  const usedIds = new Set();
  const groups = [];

  for (const seat of seats) {
    if (usedIds.has(seat.seatId)) continue;
    const group = getSeatGroup(seat, seatsById);
    if (!group) {
      usedIds.add(seat.seatId);
      continue;
    }

    group.forEach((item) => usedIds.add(item.seatId));
    if (
      isSelectableSeatGroup(group)
      && group.every((item) => selectedIds.has(item.seatId))
    ) {
      groups.push(group);
    }
  }
  return groups;
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function reconcileSelectedSeatIds(seats, selectedSeatIds) {
  const seatsById = new Map(seats.map((seat) => [seat.seatId, seat]));
  const selectedIds = new Set(selectedSeatIds);
  const validIds = new Set();

  for (const seatId of selectedSeatIds) {
    const seat = seatsById.get(seatId);
    if (!seat || seat.status !== 'available' || !hasValidPrice(seat)) continue;
    if (!seat.couplePairId) {
      validIds.add(seatId);
      continue;
    }
    const partner = seatsById.get(seat.couplePairId);
    if (
      partner
      && partner.seatType === 'couple'
      && partner.couplePairId === seatId
      && partner.status === 'available'
      && hasValidPrice(partner)
      && selectedIds.has(partner.seatId)
    ) {
      validIds.add(seatId);
      validIds.add(partner.seatId);
    }
  }

  return selectedSeatIds.filter((seatId) => validIds.has(seatId));
}

export function SeatMap({ seats, selectedSeatIds = [], onSelectionChange }) {
  const rows = [...new Set(seats.map((seat) => seat.rowLabel))]
    .sort((left, right) => left.localeCompare(right));
  const seatNumbers = [...new Set(seats.map((seat) => seat.seatNumber))].sort((a, b) => a - b);
  const columnsBySeatNumber = new Map(seatNumbers.map((number, index) => [number, index + 1]));
  const seatsById = new Map(seats.map((seat) => [seat.seatId, seat]));
  const seatsByRow = new Map(rows.map((rowLabel) => [
    rowLabel,
    seats
      .filter((seat) => seat.rowLabel === rowLabel)
      .sort((left, right) => left.seatNumber - right.seatNumber),
  ]));
  const selectedSeatGroups = getSelectedSeatGroups(seats, selectedSeatIds);
  const selectedIds = new Set(selectedSeatGroups.flat().map((seat) => seat.seatId));

  useEffect(() => {
    if (!onSelectionChange) return;

    const selectableSelectedIds = new Set(
      getSelectedSeatGroups(seats, selectedSeatIds).flat().map((seat) => seat.seatId),
    );
    const nextSelectedSeatIds = [...new Set(
      selectedSeatIds.filter((id) => selectableSelectedIds.has(id)),
    )];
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
            <div className="min-w-0 overflow-x-auto" role="group" aria-label="Sơ đồ ghế theo hàng">
              <div className="mx-auto w-max space-y-4 px-1 pb-2">
                <div className="ml-10 rounded-t-[50%] border-t-4 border-blue-400 bg-slate-100 px-4 py-3 text-center text-xs font-semibold tracking-[0.2em] text-slate-600">
                  MÀN HÌNH
                </div>
                {rows.map((rowLabel) => (
                  <div key={rowLabel} className="grid grid-cols-[2rem_max-content] items-center gap-2">
                    <span className="text-sm font-semibold text-slate-500" aria-hidden="true">{rowLabel}</span>
                    <div
                      className="grid w-max gap-2"
                      style={{ gridTemplateColumns: `repeat(${seatNumbers.length}, 2.5rem)` }}
                      aria-label={`Ghế hàng ${rowLabel}`}
                    >
                      {seatsByRow.get(rowLabel).map((seat) => {
                        const group = getSeatGroup(seat, seatsById);
                        const isCouple = seat.seatType === 'couple';
                        const pairIsInvalid = isCouple && !group;
                        const seatGroup = group ?? [seat];
                        const missingPrice = seatGroup.some((item) => !hasValidPrice(item));
                        const groupStatus = seatGroup.some((item) => item.status === 'sold')
                          ? 'sold'
                          : seatGroup.some((item) => item.status === 'held') ? 'held' : seat.status;
                        const isSelected = group
                          && group.every((item) => selectedIds.has(item.seatId));
                        const disabled = !isSelectableSeatGroup(group) || !onSelectionChange;
                        const typeLabel = seatTypeConfig[seat.seatType]?.label ?? 'Ghế';
                        const partner = group?.find((item) => item.seatId !== seat.seatId);
                        const statusLabel = pairIsInvalid
                          ? 'Cặp ghế không hợp lệ'
                          : isSelected ? 'Đã chọn'
                            : groupStatus === 'available' && missingPrice ? 'Chưa có giá'
                              : seatStatusConfig[groupStatus]?.label ?? groupStatus;
                        const priceLabel = missingPrice
                          ? 'Chưa có giá'
                          : formatVnd(seatGroup.reduce((sum, item) => sum + Number(item.amountVnd), 0));
                        const seatName = getSeatLabel(seat);
                        const pairName = partner ? `, cặp với ${getSeatLabel(partner)}` : '';
                        const title = pairIsInvalid
                          ? 'Cặp ghế không hợp lệ'
                          : groupStatus === 'held'
                            ? 'Đang có người giữ'
                            : groupStatus === 'sold'
                              ? 'Đã bán'
                              : `${typeLabel} · ${priceLabel}`;

                        return (
                          <button
                            key={seat.seatId}
                            type="button"
                            aria-label={`${typeLabel} ${seatName}${pairName}, ${statusLabel}${statusLabel === priceLabel ? '' : `, ${priceLabel}`}`}
                            aria-pressed={Boolean(isSelected)}
                            disabled={disabled}
                            title={title}
                            style={{ gridColumn: columnsBySeatNumber.get(seat.seatNumber) }}
                            onClick={() => toggleSeat(group)}
                            className={cn(
                              'h-10 w-10 shrink-0 rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2',
                              seatTypeConfig[seat.seatType]?.className ?? seatTypeConfig.standard.className,
                              seatStatusConfig[groupStatus]?.className,
                              groupStatus === 'available' && missingPrice && missingPriceClassName,
                              isSelected && selectedSeatClassName,
                            )}
                          >
                            {seat.seatNumber}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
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
    { label: 'Chưa có giá', className: missingPriceClassName },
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
  const selectedSeats = getSelectedSeatGroups(seats, selectedSeatIds)
    .flat()
    .sort((left, right) => (
      left.rowLabel.localeCompare(right.rowLabel) || left.seatNumber - right.seatNumber
    ));
  const total = selectedSeats.reduce((sum, seat) => sum + Number(seat.amountVnd), 0);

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
        <p className="text-xs leading-5 text-slate-500">{import.meta.env.MODE === 'cloud-preview' ? 'Giá tham khảo theo ghế hiện tại; không giữ ghế hoặc tạo đơn trên Cloud Preview.' : 'Tạm tính theo giá ghế hiện tại. Giá cuối cùng được xác nhận ở bước đặt vé.'}</p>
      </CardContent>
    </Card>
  );
}
