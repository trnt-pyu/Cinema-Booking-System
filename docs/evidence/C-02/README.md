# C-02 SeatMap UI Foundation

The demo at `/booking/demo` uses `DEMO_SEATS` as sample input. `SeatMap` receives the seat availability records, selected IDs, and selection callback as props; it does not own or import demo data. The record shape follows `SeatAvailability` in `docs/openapi.yaml`:

```js
{
  seatId,         // UUID identifying this seat
  rowLabel,       // row shown in the map
  seatNumber,     // integer shown beside the row label
  seatType,       // standard | vip | couple
  status,         // available | held | sold
  amountVnd,      // per-seat price supplied for this seat's seatType
  couplePairId,   // UUID of the partner seat; links are reciprocal
}
```

`selectedSeatIds` contains `seatId` values. User-facing labels use the row and seat number rather than exposing API identifiers. A couple pair is valid only when both `couplePairId` values point to the other seat's `seatId`; paired seats may be in different rows and are selected together while remaining at their configured positions. Held/sold seats and malformed pairs cannot be selected. If an updated availability payload invalidates a current selection, the UI removes both IDs through `onSelectionChange` and excludes them from the summary. All rows share one horizontally scrollable map viewport.

`SeatMapLegend` derives its labels and colors from the same configuration used by the map. `SelectedSeatsSummary` derives the selected-seat list and VND total from current, selectable records. `amountVnd` is the price of one seat; selecting a couple pair selects both seats and sums both amounts. The demo total is illustrative only; the booking/payment server remains authoritative for the final amount.

`SeatMap` consumes the `SeatAvailability` contract from `docs/openapi.yaml` (`seatId`, `amountVnd`). It does not accept the cinema-layout `Seat` DTO shape (`id`) or infer prices. A caller using another DTO must adapt it to `SeatAvailability` before passing it to the component.

## Evidence

- All four images capture the booking `<main>` area, omitting site-wide navigation and footer so the evidence focuses on C-02.
- `01-desktop.png` — 1440px desktop layout with standard seat A1 selected and the summary beside the map.
- `02-mobile.png` — 360px mobile layout with A1 selected; the map can scroll horizontally without page-level overflow.
- `03-tablet-768.png` — 768px tablet layout with the map and summary stacked and A1 selected.
- `04-long-row-360.png` — 360px viewport scrolled to the end of the 10-seat row; B9 is focused and selected with Enter, while sold seat B10 remains visible.

Component tests cover keyboard navigation, selecting reciprocal couple pairs (including cross-row pairs), clearing invalidated selections and totals, and sorting a 10-seat row from unordered input inside the shared scroll region.

Responsive checks used CSS viewport widths of 1440px, 1280px, 768px and 360px. Document `scrollWidth` stayed within `innerWidth` at every width. At 360px, the page measured 345px wide inside a 360px viewport; the shared map scroll region was 263px wide with 672px of content. Scrolling to `scrollLeft=409` exposed B8–B10, and Enter selected B9; the summary showed B9 and 95,000 VND.

## Validation

Validation results:

- `frontend/`: `npm test` — 91 tests passed; `npm run lint` — passed; `npm run build` — passed (344.78 kB entry bundle).
- `backend/`: `npm test` — 162 tests passed; `npm run lint` — passed.
- OpenAPI YAML syntax and required operations — passed.

PostgreSQL integration tests were not run locally; the GitHub CI run after push passed them. These checks cover the UI and mock data only; no server-side seat hold, real-time availability, or booking is performed by this demo.
