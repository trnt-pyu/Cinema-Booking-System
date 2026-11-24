// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeatMap, SeatMapLegend, SelectedSeatsSummary } from './SeatMap.jsx';

afterEach(cleanup);

const testSeats = [
  { id: 'A1', rowLabel: 'A', seatNumber: 1, seatType: 'standard', status: 'available', priceVnd: 90000 },
  { id: 'A2', rowLabel: 'A', seatNumber: 2, seatType: 'vip', status: 'held', priceVnd: 120000 },
  { id: 'A3', rowLabel: 'A', seatNumber: 3, seatType: 'standard', status: 'sold', priceVnd: 90000 },
  { id: 'B1', rowLabel: 'B', seatNumber: '1-2', seatType: 'couple', status: 'available', priceVnd: 200000, couplePairId: 'pair-1' },
  { id: 'B2', rowLabel: 'B', seatNumber: '1-2', seatType: 'couple', status: 'available', priceVnd: 200000, couplePairId: 'pair-1' },
];

describe('SeatMap', () => {
  it('renders the supplied seats and disables held and sold seats', () => {
    const onSelectionChange = vi.fn();
    render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);

    expect(screen.getByRole('button', { name: /Ghế thường A1/ }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: /Ghế VIP A2/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế thường A3/ }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /Ghế đôi B1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Ghế VIP A2/ }).title).toBe('Đang có người giữ');
  });

  it('reports selected and deselected seats through the supplied callback', () => {
    const onSelectionChange = vi.fn();
    const { rerender } = render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);
    const availableSeat = screen.getByRole('button', { name: /Ghế thường A1/ });

    fireEvent.click(availableSeat);
    expect(onSelectionChange).toHaveBeenLastCalledWith(['A1']);

    rerender(<SeatMap seats={testSeats} selectedSeatIds={['A1']} onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ghế thường A1/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it('selects and deselects both seats in a couple pair atomically', () => {
    const onSelectionChange = vi.fn();
    const { rerender } = render(<SeatMap seats={testSeats} onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ghế đôi B1, B2/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(['B1', 'B2']);

    rerender(<SeatMap seats={testSeats} selectedSeatIds={['B1', 'B2']} onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ghế đôi B1, B2/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it('keeps an incomplete or unavailable couple pair unselectable', () => {
    const onSelectionChange = vi.fn();
    const incompletePair = testSeats.filter((seat) => seat.id !== 'B2');
    const { rerender } = render(<SeatMap seats={incompletePair} onSelectionChange={onSelectionChange} />);
    expect(screen.getByRole('button', { name: /Ghế đôi B1/ }).disabled).toBe(true);
    expect(onSelectionChange).not.toHaveBeenCalled();

    const unavailablePair = testSeats.map((seat) => (
      seat.id === 'B2' ? { ...seat, status: 'held' } : seat
    ));
    rerender(<SeatMap seats={unavailablePair} onSelectionChange={onSelectionChange} />);
    const couplePair = screen.getByRole('button', { name: /Ghế đôi B1, B2/ });
    expect(couplePair.disabled).toBe(true);
    expect(couplePair.getAttribute('aria-label')).toContain('Đang được giữ');
    expect(couplePair.title).toBe('Đang có người giữ');
  });
});

describe('SeatMapLegend and SelectedSeatsSummary', () => {
  it('shows the legend and computes the selected-seat total from supplied data', () => {
    render(
      <>
        <SeatMapLegend />
        <SelectedSeatsSummary seats={testSeats} selectedSeatIds={['A1', 'B1', 'B2']} />
      </>,
    );

    expect(screen.getByLabelText('Chú thích trạng thái ghế')).toBeTruthy();
    expect(screen.getByText('Ghế thường')).toBeTruthy();
    expect(screen.getByText('Ghế VIP')).toBeTruthy();
    expect(screen.getByText('Đang giữ')).toBeTruthy();
    expect(screen.getByText('A1, B1, B2').getAttribute('aria-live')).toBe('polite');
    expect(screen.getByLabelText(/^Tổng tiền/).textContent).toBe('490.000 ₫');
  });
});
