# C-02 SeatMap UI Foundation

The demo at `/booking/demo` uses `DEMO_SEATS` as sample input. `SeatMap` receives the seat availability records, selected IDs, and selection callback as props; it does not own or import demo data. The record shape follows `SeatAvailability` in `docs/openapi.yaml`:

```js
{
  seatId,         // UUID identifying this seat
  rowLabel,       // row shown in the map
  seatNumber,     // integer shown beside the row label
  seatType,       // standard | vip | couple
  status,         // available | held | sold
  amountVnd,      // per-seat price, or null when no price is configured
  couplePairId,   // UUID of the partner seat; links are reciprocal
}
```

`selectedSeatIds` contains `seatId` values. User-facing labels use the row and seat number rather than exposing API identifiers. A couple pair is valid only when both `couplePairId` values point to the other seat's `seatId`; paired seats may be in different rows and are selected together while remaining at their configured positions. Held/sold seats, malformed pairs and seats with missing prices cannot be selected; a couple pair requires both prices. A configured zero price is valid. If updated availability or pricing invalidates a selection, the UI removes the affected IDs through `onSelectionChange` and excludes them from the summary. All rows share one horizontally scrollable map viewport. Columns correspond to the sorted distinct seat numbers present across all rows; absent seats leave gaps, without allocating columns for numbers absent everywhere.

`SeatMapLegend` derives its labels and colors from the same configuration used by the map. `SelectedSeatsSummary` derives the selected-seat list and VND total from current, selectable records. `amountVnd` is the price of one seat; selecting a couple pair selects both seats and sums both amounts. The demo total is illustrative only; the booking/payment server remains authoritative for the final amount.

`SeatMap` consumes the `SeatAvailability` contract from `docs/openapi.yaml` (`seatId`, `amountVnd`). It does not accept the cinema-layout `Seat` DTO shape (`id`) or infer prices. A caller using another DTO must adapt it to `SeatAvailability` before passing it to the component.

## Evidence

- The following four images were captured from the booking `<main>` area at commit `4522947`, before the missing-price and column-alignment changes:
- `01-desktop.png` — 1440px desktop layout with standard seat A1 selected and the summary beside the map.
- `02-mobile.png` — 360px mobile layout with A1 selected; the map can scroll horizontally without page-level overflow.
- `03-tablet-768.png` — 768px tablet layout with the map and summary stacked and A1 selected.
- `04-long-row-360.png` — 360px viewport scrolled to the end of the 10-seat row; B9 is focused and selected with Enter, while sold seat B10 remains visible.
- `05-sparse-row-360-start.png` and `06-sparse-row-360-end.png` — current component with a browser-only test fixture at a 360px CSS viewport, before and after horizontal scrolling. Row A has seats 1–10; row B has seats 1, 3, 7, 9 and 10, with non-adjacent couple seats B3/B9. The equal-width seats align with the same numbers in row A.

Component tests cover keyboard navigation, selecting reciprocal couple pairs (including cross-row pairs), clearing invalidated selections and totals, sparse and large seat numbers, missing and zero prices, and sorting a 10-seat row from unordered input inside the shared scroll region.

At commit `4522947`, responsive checks used CSS viewport widths of 1440px, 1280px, 768px and 360px. Document `scrollWidth` stayed within `innerWidth` at every width. At 360px, the page measured 345px wide; the shared map region was 263px wide with 672px of content. Scrolling to `scrollLeft=409` exposed B8–B10, and Enter selected B9; the summary showed B9 and 95,000 VND. For the new sparse-row fixture at 360px, browser measurements confirmed A3/B3 and A9/B9 have identical horizontal positions and 40px widths before and after scrolling; no page-level horizontal overflow occurred.

## Validation

Validation results:

- Current frontend: `npm test` — 97 tests passed; `npm run lint` — passed; `npm run build` — passed (344.78 kB entry bundle).
- At commit `4522947`: backend `npm test` — 162 tests passed; `npm run lint` — passed; OpenAPI YAML syntax and required operations — passed.

PostgreSQL integration tests were not run locally; GitHub CI for commit `4522947` passed them. No server-side seat hold, real-time availability, or booking is performed by this demo.
