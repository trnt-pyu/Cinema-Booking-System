// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';

afterEach(cleanup);

const seatIds = {
  a1: '00000000-0000-4000-8000-000000000001',
  a2: '00000000-0000-4000-8000-000000000002',
  a3: '00000000-0000-4000-8000-000000000003',
  b1: '00000000-0000-4000-8000-000000000004',
  b2: '00000000-0000-4000-8000-000000000005',
};

const testSeats = [
  { seatId: seatIds.a1, rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', amountVnd: 90000 },
  { seatId: seatIds.a2, rowLabel: 'A', seatNumber: 2, seatType: 'vip', status: 'held', amountVnd: 120000 },
  { seatId: seatIds.a3, rowLabel: 'A', seatNumber: 3, seatType: 'standard', status: 'sold', amountVnd: 90000 },
  { seatId: seatIds.b1, rowLabel: 'B', seatNumber: 1, seatType: 'couple', status: 'available', amountVnd: 200000, couplePairId: seatIds.b2 },
  { seatId: seatIds.b2, rowLabel: 'B', seatNumber: 2, seatType: 'couple', status: 'available', amountVnd: 200000, couplePairId: seatIds.b1 },
];

describe('SeatMap', () => {
  it('renders the supplied availability contract and disables held and sold seats', () => {
    const onSelectionChange = vi.fn();
    render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);

    expect(screen.getByRole('button', { name: /Ghế thường A1/ }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: /Ghế VIP A2/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế thường A3/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế đôi B1, cặp với B2/ }).textContent).toBe('1');
    expect(screen.getByRole('button', { name: /Ghế VIP A2/ }).title).toBe('Đang có người giữ');
    expect(document.body.textContent).not.toContain(seatIds.a1);
  });

  it('disables seats with missing or malformed prices without rendering a NaN total', () => {
    const invalidPriceSeats = [
      { ...testSeats[0], amountVnd: null },
      { ...testSeats[1], seatId: 'invalid-price', seatNumber: 4, status: 'available', amountVnd: 'invalid' },
    ];
    render(
      <>
        <SeatMap seats={invalidPriceSeats} onSelectionChange={vi.fn()} />
        <SelectedSeatsSummary seats={invalidPriceSeats} selectedSeatIds={[seatIds.a1, 'invalid-price']} />
      </>,
    );

    expect(screen.getByRole('button', { name: /Ghế thường A1, Chưa có giá/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế VIP A4, Chưa có giá/ }).disabled).toBe(true);
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('0 ₫');
    expect(document.body.textContent).not.toContain('NaN');
  });

  it('reports selected and deselected seats by ID', () => {
    const onSelectionChange = vi.fn();
    const { rerender } = render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);

    fireEvent.click(screen.getByRole('button', { name: /Ghế thường A1/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.a1]);

    rerender(<SeatMap seats={testSeats} selectedSeatIds={[seatIds.a1]} onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ghế thường A1/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it('selects and deselects reciprocal couple seats atomically', () => {
    const onSelectionChange = vi.fn();
    const { rerender } = render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ghế đôi B1, cặp với B2/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.b1, seatIds.b2]);

    rerender(
      <SeatMap
        seats={testSeats}
        selectedSeatIds={[seatIds.b1, seatIds.b2]}
        onSelectionChange={onSelectionChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Ghế đôi B1, cặp với B2/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it('keeps incomplete or non-reciprocal couple links unselectable', () => {
    const onSelectionChange = vi.fn();
    const incompletePair = testSeats.filter((seat) => seat.seatId !== seatIds.b2);
    const { rerender } = render(<SeatMap seats={incompletePair} onSelectionChange={onSelectionChange} />);
    expect(screen.getByRole('button', { name: /Cặp ghế không hợp lệ/ }).disabled).toBe(true);

    const nonReciprocalPair = testSeats.map((seat) => (
      seat.seatId === seatIds.b2 ? { ...seat, couplePairId: seatIds.b2 } : seat
    ));
    rerender(<SeatMap seats={nonReciprocalPair} onSelectionChange={onSelectionChange} />);
    expect(screen.getAllByRole('button', { name: /Cặp ghế không hợp lệ/ })).toHaveLength(2);
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('clears selected seats when updated availability makes them unavailable', () => {
    const onSelectionChange = vi.fn();
    const selectedSeatIds = [seatIds.a1];
    const { rerender } = render(
      <>
        <SeatMap seats={testSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={testSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );

    const updatedSeats = testSeats.map((seat) => (
      seat.seatId === seatIds.a1 ? { ...seat, status: 'held' } : seat
    ));
    rerender(
      <>
        <SeatMap seats={updatedSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={updatedSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );

    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByText('Chưa chọn ghế')).toBeTruthy();
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('0 ₫');
  });

  it.each(['held', 'sold'])('clears both selected couple seats when either seat becomes %s', (status) => {
    const onSelectionChange = vi.fn();
    const selectedSeatIds = [seatIds.b1, seatIds.b2];
    const { rerender } = render(
      <>
        <SeatMap seats={testSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={testSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );
    const updatedSeats = testSeats.map((seat) => (
      seat.seatId === seatIds.b2 ? { ...seat, status } : seat
    ));

    rerender(
      <>
        <SeatMap seats={updatedSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={updatedSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );

    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByText('Chưa chọn ghế')).toBeTruthy();
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('0 ₫');
  });

  it('keeps seats in their actual rows and selects a reciprocal couple pair across rows', () => {
    const crossRowSeats = [
      { ...testSeats[0], seatType: 'couple', couplePairId: seatIds.b2 },
      ...testSeats.slice(1, 3),
      { ...testSeats[4], couplePairId: seatIds.a1 },
    ];
    const onSelectionChange = vi.fn();
    render(
      <>
        <SeatMap seats={crossRowSeats} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={crossRowSeats} selectedSeatIds={[seatIds.a1, seatIds.b2]} />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Ghế đôi B2, cặp với A1/ }));

    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.a1, seatIds.b2]);
    expect(screen.getByText('A1, B2')).toBeTruthy();
  });

  it('orders unordered seats and rows, and uses one shared horizontal scroll region', () => {
    const seats = Array.from({ length: 10 }, (_, index) => ({
      seatId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      rowLabel: 'A',
      seatNumber: index + 1,
      seatType: 'standard',
      status: 'available',
      amountVnd: 90000,
    })).reverse();
    seats.push({
      seatId: '00000000-0000-4000-8000-000000000011',
      rowLabel: 'B',
      seatNumber: 1,
      seatType: 'standard',
      status: 'available',
      amountVnd: 90000,
    });
    const onSelectionChange = vi.fn();
    render(<SeatMap seats={seats} onSelectionChange={onSelectionChange} />);

    const scrollRegion = screen.getByRole('group', { name: 'Sơ đồ ghế theo hàng' });
    expect(scrollRegion.className).toContain('overflow-x-auto');
    expect(screen.getAllByRole('group').filter((element) => element.className.includes('overflow-x-auto'))).toHaveLength(1);
    const lastSeat = screen.getByRole('button', { name: /Ghế thường A10/ });
    expect(lastSeat.className).toContain('shrink-0');
    const rowButtons = screen.getAllByRole('button', { name: /Ghế thường A/ });
    expect(rowButtons.map((button) => button.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    fireEvent.click(lastSeat);
    expect(onSelectionChange).toHaveBeenLastCalledWith([seats.find((seat) => seat.seatNumber === 10).seatId]);
  });

  it('aligns sparse seat numbers across rows and types without allocating columns up to the largest number', () => {
    const seats = [
      { ...testSeats[0] },
      { ...testSeats[1], status: 'available' },
      { ...testSeats[2], status: 'available' },
      { ...testSeats[3], seatNumber: 1 },
      { ...testSeats[4], seatNumber: 3 },
      { ...testSeats[0], seatId: 'large', rowLabel: 'B', seatNumber: 2147483647 },
    ].reverse();
    const onSelectionChange = vi.fn();
    render(<SeatMap seats={seats} onSelectionChange={onSelectionChange} />);

    const a1 = screen.getByRole('button', { name: /Ghế thường A1/ });
    const a2 = screen.getByRole('button', { name: /Ghế VIP A2/ });
    const a3 = screen.getByRole('button', { name: /Ghế thường A3/ });
    const b1 = screen.getByRole('button', { name: /Ghế đôi B1/ });
    const b3 = screen.getByRole('button', { name: /Ghế đôi B3/ });
    const last = screen.getByRole('button', { name: /Ghế thường B2147483647/ });

    expect(a1.style.gridColumn).toBe(b1.style.gridColumn);
    expect(a3.style.gridColumn).toBe(b3.style.gridColumn);
    expect(a2.style.gridColumn).not.toBe(b3.style.gridColumn);
    expect(last.style.gridColumn).toBe('4');
    expect(b1.parentElement.style.gridTemplateColumns).toBe('repeat(4, 2.5rem)');
    expect(a1.className).toContain('w-10');
    expect(b1.className).toContain('w-10');
    fireEvent.click(b3);
    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.b1, seatIds.b2]);
    expect(b3.closest('[role="group"]').className).toContain('overflow-x-auto');
  });

  it('disables a seat with no price, while allowing a configured zero price', () => {
    const seats = testSeats.map((seat) => {
      if (seat.seatId === seatIds.a1) return { ...seat, amountVnd: null };
      if (seat.seatId === seatIds.a2) return { ...seat, status: 'available', amountVnd: 0 };
      return seat;
    });
    const onSelectionChange = vi.fn();
    render(
      <>
        <SeatMap seats={seats} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={seats} selectedSeatIds={[seatIds.a2]} />
      </>,
    );
    const missing = screen.getByRole('button', { name: /Ghế thường A1.*Chưa có giá/ });
    const free = screen.getByRole('button', { name: /Ghế VIP A2/ });
    expect(missing.disabled).toBe(true);
    expect(missing.title).toContain('Chưa có giá');
    expect(free.disabled).toBe(false);
    fireEvent.click(missing);
    expect(onSelectionChange).not.toHaveBeenCalled();
    fireEvent.click(free);
    expect(onSelectionChange).toHaveBeenCalledWith([seatIds.a2]);
    expect(screen.getByText('A2')).toBeTruthy();
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('0 ₫');
  });

  it.each([[seatIds.b1], [seatIds.b2], [seatIds.b1, seatIds.b2]])(
    'disables and reconciles the whole couple pair when prices are missing for %s',
    (missingIds) => {
      const onSelectionChange = vi.fn();
      const selectedSeatIds = [seatIds.a1, seatIds.b1, seatIds.b2];
      const updatedSeats = testSeats.map((seat) => (
        missingIds.includes(seat.seatId) ? { ...seat, amountVnd: null } : seat
      ));
      const { rerender } = render(
        <>
          <SeatMap seats={testSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
          <SelectedSeatsSummary seats={testSeats} selectedSeatIds={selectedSeatIds} />
        </>,
      );
      rerender(
        <>
          <SeatMap seats={updatedSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
          <SelectedSeatsSummary seats={updatedSeats} selectedSeatIds={selectedSeatIds} />
        </>,
      );

      expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.a1]);
      expect(screen.getByRole('button', { name: /Ghế đôi B1.*Chưa có giá/ }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: /Ghế đôi B2.*Chưa có giá/ }).disabled).toBe(true);
      expect(screen.getByText('A1')).toBeTruthy();
      expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('90.000 ₫');
    },
  );

  it('removes a selected seat when its price becomes missing and retains other selections', () => {
    const onSelectionChange = vi.fn();
    const selectedSeatIds = [seatIds.a1, seatIds.b1, seatIds.b2];
    const updatedSeats = testSeats.map((seat) => (
      seat.seatId === seatIds.a1 ? { ...seat, amountVnd: null } : seat
    ));
    const { rerender } = render(
      <>
        <SeatMap seats={testSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={testSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );
    rerender(
      <>
        <SeatMap seats={updatedSeats} selectedSeatIds={selectedSeatIds} onSelectionChange={onSelectionChange} />
        <SelectedSeatsSummary seats={updatedSeats} selectedSeatIds={selectedSeatIds} />
      </>,
    );
    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.b1, seatIds.b2]);
    expect(screen.getByText('B1, B2')).toBeTruthy();
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('400.000 ₫');
  });

  it('supports Tab, Shift+Tab, Enter and Space for available seats but skips held/sold seats', async () => {
    const onSelectionChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Ghế thường A1/ }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Ghế đôi B1/ }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Ghế thường A1/ }));
    expect(onSelectionChange).not.toHaveBeenCalled();

    const firstSeat = screen.getByRole('button', { name: /Ghế thường A1/ });
    expect(firstSeat.className).toContain('focus-visible:ring-2');
    await user.keyboard('{Enter}');
    expect(onSelectionChange).toHaveBeenLastCalledWith([seatIds.a1]);

    rerender(<SeatMap seats={testSeats} selectedSeatIds={[seatIds.a1]} onSelectionChange={onSelectionChange} />);
    screen.getByRole('button', { name: /Ghế thường A1/ }).focus();
    await user.keyboard(' ');
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByRole('button', { name: /Ghế VIP A2/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế thường A3/ }).disabled).toBe(true);
  });

  it('shows an empty state when no seat data is supplied', () => {
    render(<SeatMap seats={[]} onSelectionChange={vi.fn()} />);
    expect(screen.getByText('Chưa có sơ đồ ghế')).toBeTruthy();
  });
});

describe('SeatMapLegend and SelectedSeatsSummary', () => {
  it('shows the legend and sums the price of each selected seat, including both couple seats', () => {
    render(
      <>
        <SeatMapLegend />
        <SelectedSeatsSummary
          seats={testSeats}
          selectedSeatIds={[seatIds.a1, seatIds.b1, seatIds.b2]}
        />
      </>,
    );

    expect(screen.getByLabelText('Chú thích trạng thái ghế')).toBeTruthy();
    expect(screen.getByText('Ghế thường')).toBeTruthy();
    expect(screen.getByText('Ghế VIP')).toBeTruthy();
    expect(screen.getByText('Đang được giữ')).toBeTruthy();
    expect(screen.getByText('A1, B1, B2').getAttribute('aria-live')).toBe('polite');
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('490.000 ₫');
  });
});
