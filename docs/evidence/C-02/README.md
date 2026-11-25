# C-02 SeatMap UI Foundation

The demo at `/booking/demo` uses `DEMO_SEATS` as sample input. `SeatMap` receives the seat availability records, selected IDs, and selection callback as props; it does not own or import demo data. The record shape follows `SeatAvailability` in `docs/openapi.yaml`:

```js
{
  seatId,         // UUID identifying this seat
  rowLabel,       // row shown in the map
  seatNumber,     // integer shown beside the row label
  seatType,       // standard | vip | couple
  status,         // available | held | sold
  amountVnd,      // supplied amount for this seat
  couplePairId,   // UUID of the partner seat; links are reciprocal
}
```

`selectedSeatIds` contains `seatId` values. User-facing labels use the row and seat number rather than exposing API identifiers. A couple pair is valid only when both `couplePairId` values point to the other seat's `seatId`; it can only be toggled together. Held/sold seats and malformed pairs cannot be selected. If an updated availability payload invalidates a current selection, the UI removes it through `onSelectionChange` and excludes it from the summary. A long row stays on one lane and can be scrolled horizontally on narrow screens.

`SeatMapLegend` derives its labels and colors from the same configuration used by the map. `SelectedSeatsSummary` derives the selected-seat list and VND total from current, selectable records. Amounts in this demo are summed per selected seat; the business rule for whether a couple-seat price represents one seat or the pair still needs confirmation before booking integration.

## Evidence

- `01-desktop.png` — 1440px desktop demo with standard seat A1 selected, showing the VND total alongside available, held, sold, VIP and couple seats.
- `02-mobile.png` — 360px mobile view of the same selected-seat state; the page content fits the viewport without horizontal overflow.

The demo was also checked at 768px. The layout remains responsive, and each seat row keeps a single horizontal lane that can be scrolled on narrow screens.

Component tests cover clearing a selection after an availability update (callback, selected-seat list, and total) and a 10-seat row whose non-shrinking last seat remains selectable in the horizontal lane.

## Validation

Run from `frontend/`:

```bash
npm exec -- vitest run src/features/booking/SeatMap.test.jsx
npm run lint
npm run build
```

These are UI mock-data checks only; no server-side seat hold, real-time availability, or booking is performed by this demo.
