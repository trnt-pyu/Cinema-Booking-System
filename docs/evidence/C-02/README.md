# C-02 SeatMap UI Foundation

The demo at `/booking/demo` uses `DEMO_SEATS` as sample input. `SeatMap` receives the seats, selected IDs, and selection callback as props; it does not own or import demo data. The seat shape is:

```js
{
  id,             // unique seat identifier
  rowLabel,       // row shown in the map
  seatNumber,     // label shown on the seat
  seatType,       // standard | vip | couple
  status,         // available | held | sold
  priceVnd,       // price for this seat in VND
  couplePairId,   // required for couple seats; exactly two seats share the ID
}
```

`SeatMapLegend` displays shared seat-type and status colors. `SelectedSeatsSummary` derives the selected-seat list and VND total from its props. Unavailable seats cannot be selected, and a couple pair is toggled together.

## Evidence

- `01-desktop.png` — 1440px desktop demo with standard seat A1 selected, showing the VND total alongside available, held, sold, VIP and couple seats.
- `02-mobile.png` — 360px mobile view of the same selected-seat state; the page content fits the viewport without horizontal overflow.

## Validation

Run from `frontend/`:

```bash
npm exec -- vitest run src/features/booking/SeatMap.test.jsx
npm run lint
npm run build
```

These are UI mock-data checks only; no server-side seat hold, real-time availability, or booking is performed by this demo.
