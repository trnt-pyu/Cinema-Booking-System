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
  ...Array.from({ length: 10 }, (_, index) => index + 1).map((seatNumber) => ({
    seatId: demoSeatId(seatNumber <= 5 ? 4 + seatNumber : 14 + seatNumber),
    rowLabel: 'B',
    seatNumber,
    seatType: seatNumber === 3 || seatNumber === 8 ? 'vip' : 'standard',
    status: seatNumber === 5 ? 'held' : seatNumber === 10 ? 'sold' : 'available',
    amountVnd: seatNumber === 3 || seatNumber === 8 ? 120000 : 95000,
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
