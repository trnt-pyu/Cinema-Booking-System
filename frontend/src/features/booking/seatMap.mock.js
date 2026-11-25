function demoSeatId(number) {
  return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
}

export const DEMO_SEATS = [
  ...[1, 2, 3, 4].map((seatNumber) => ({
    seatId: demoSeatId(seatNumber),
    rowLabel: 'A',
    seatNumber,
    seatType: seatNumber < 3 ? 'standard' : 'vip',
    status: seatNumber === 4 ? 'sold' : 'available',
    amountVnd: seatNumber < 3 ? 95000 : 120000,
  })),
  ...[1, 2, 3, 4, 5].map((seatNumber) => ({
    seatId: demoSeatId(4 + seatNumber),
    rowLabel: 'B',
    seatNumber,
    seatType: seatNumber === 3 ? 'vip' : 'standard',
    status: seatNumber === 5 ? 'held' : 'available',
    amountVnd: seatNumber === 3 ? 120000 : 95000,
  })),
  ...[1, 2].map((seatNumber) => ({
    seatId: demoSeatId(10 + seatNumber),
    rowLabel: 'C',
    seatNumber,
    seatType: 'couple',
    status: 'available',
    amountVnd: 105000,
    couplePairId: demoSeatId(seatNumber === 1 ? 12 : 11),
  })),
  ...[3, 4].map((seatNumber) => ({
    seatId: demoSeatId(10 + seatNumber),
    rowLabel: 'C',
    seatNumber,
    seatType: 'couple',
    status: 'available',
    amountVnd: 105000,
    couplePairId: demoSeatId(seatNumber === 3 ? 14 : 13),
  })),
];
