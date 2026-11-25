# C-02 SeatMap UI Foundation

The demo at `/booking/demo` uses `DEMO_SEATS` as sample input. `SeatMap` receives the seat availability records, selected IDs, and selection callback as props; it does not own or import demo data. The record shape follows `SeatAvailability` in `docs/openapi.yaml`:

```js
{
  seatId,         // UUID identifying this seat
  rowLabel,       // row shown in the map
  seatNumber,     // integer shown beside the row label
  seatType,       // standard | vip | couple
  status,         // available | held | sold
<<<<<<< HEAD
  amountVnd,      // price for this individual seat, including each couple seat
=======
  amountVnd,      // supplied amount for this seat
>>>>>>> ac1fbe123200dd5c74722c48e7ccbb09734f9c14
  couplePairId,   // UUID of the partner seat; links are reciprocal
}
```

`selectedSeatIds` contains `seatId` values. User-facing labels use the row and seat number rather than exposing API identifiers. A couple pair is valid only when both `couplePairId` values point to the other seat's `seatId`; it can only be toggled together. Held/sold seats and malformed pairs cannot be selected. If an updated availability payload invalidates a current selection, the UI removes it through `onSelectionChange` and excludes it from the summary. A long row stays on one lane and can be scrolled horizontally on narrow screens.

<<<<<<< HEAD
`SeatMapLegend` derives its labels and colors from the same configuration used by the map. `SelectedSeatsSummary` derives the selected-seat list and VND total from current, selectable records. `amountVnd` is the price of one individual seat; selecting a couple pair selects both seats and sums both amounts. The booking/payment server remains authoritative for the final amount.

`SeatMap` consumes the `SeatAvailability` contract from `docs/openapi.yaml` (`seatId`, `amountVnd`). It does not accept the cinema-layout `Seat` DTO shape (`id`) or infer prices. A caller using another DTO must adapt it to `SeatAvailability` before passing it to the component.
=======
`SeatMapLegend` derives its labels and colors from the same configuration used by the map. `SelectedSeatsSummary` derives the selected-seat list and VND total from current, selectable records. Amounts in this demo are summed per selected seat; the business rule for whether a couple-seat price represents one seat or the pair still needs confirmation before booking integration.
>>>>>>> ac1fbe123200dd5c74722c48e7ccbb09734f9c14

## Evidence

- `01-desktop.png` — 1440px desktop demo with standard seat A1 selected, showing the VND total alongside available, held, sold, VIP and couple seats.
- `02-mobile.png` — 360px mobile view of the same selected-seat state; the page content fits the viewport without horizontal overflow.

<<<<<<< HEAD
Responsive browser checks used CSS viewport widths of 1280px, 768px, and 360px. At 1280px the map and summary use two columns; at 768px and 360px they stack into one column. None of the three widths causes page-level horizontal overflow. Long seat rows retain their own horizontal scroll lane; the component test verifies that the last seat in a 10-seat row remains selectable.
=======
The demo was also checked at 768px. The layout remains responsive, and each seat row keeps a single horizontal lane that can be scrolled on narrow screens.
>>>>>>> ac1fbe123200dd5c74722c48e7ccbb09734f9c14

Component tests cover clearing a selection after an availability update (callback, selected-seat list, and total) and a 10-seat row whose non-shrinking last seat remains selectable in the horizontal lane.

## Validation

Run from `frontend/`:

```bash
npm exec -- vitest run src/features/booking/SeatMap.test.jsx
npm run lint
npm run build
```

These are UI mock-data checks only; no server-side seat hold, real-time availability, or booking is performed by this demo.
