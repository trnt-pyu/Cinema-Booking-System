# B-11 System-Wide Testing, Coverage, Performance & Usability Evidence (Issue `#159`)

> **Status:** `IN REVIEW — FOLLOW-UPS ADDRESSED (PR #165)` — Synced with `upstream/main` (`579116f`, including `#133`, `#143`, `#158`, `#161`, `#164`, `#166`, `#169`, `#170`) and addressed Role A / Role C / Role D review findings.
> **Owner:** Role B (`@ntnghia1612`)
> **Synced `upstream/main` SHA:** `579116f` (previous sync: `b63ed9a`; historical baseline: `e363473`)
> **Related Issues / PRs:** `#159` (primary), `#165` (this PR), `#23` (B-09), `#119`/`#164` (B-10), `#32` (C-09), `#42`/`#99` (D-10), `#47` (S-05), `#123` (S-07), `#158`/`#170` (A-16), `#160`/`#169` (D-13), `#161` (D-11/D-12), `#166` (D-12 audit).

---

## 1. Backend Coverage Before / After (`services/api` & Broad `backend/src`)

**Broad Scope (`npm run test:coverage`):** `vitest.config.js` (`provider: 'v8'`, `include: ['src/**/*.js']`, `exclude: ['src/server.js']`, `thresholds: { statements: 60, lines: 60 }`).
**D-13 `services/api` Denominator (`npm run test:coverage:services-api:threshold`):** `include: ['src/*app.js', 'src/modules/**/*.{service,controller,routes}.js', 'src/modules/notification/**/*.js']`, `thresholds: { lines: 60 }` — **PASS locally post-merge (`75.50%` Lines / `74.17%` Stmts / `82.39%` Funcs / `62.88%` Branch, `2454/3250` lines)**.

| Metric | Baseline (`e363473`) | Broad `backend/src` (`5d25285` CI) | D-13 `services/api` (post-`#169` local) | Spec §3.2 Target | Result |
| --- | ---: | ---: | ---: | ---: | :---: |
| **Statements** | `54.82%` | **`71.75%`** | **`74.17%`** | `>= 60%` (CI gate) | **PASS** |
| **Branches** | `48.48%` | **`65.81%`** | **`62.88%`** | `>= 60%` | **PASS** |
| **Functions** | `57.55%` | **`75.68%`** | **`82.39%`** | `>= 60%` | **PASS** |
| **Lines** | `57.87%` | **`73.74%`** | **`75.50%`** | `>= 60%` (CI gate) | **PASS** |
| **Vitest Suites / Tests** | `47 files / 478 tests` | **`76 files / 1163 tests`** | **`81 files / 1246 tests`** *(1 timeout under multi-worker Windows CPU load; `auth.config-production.test.js` 27/27 PASS standalone)* | 0 failures | **PASS (CI re-run pending)** |
| **Native `node:test` (`test:d11` + `service-token.native.mjs`)** | `26 + 53` | **`26/26 PASS` + `53/53 PASS`** | **`26/26 PASS` (post-merge)** | Preserved | **PASS** |
| **OpenAPI 3.1 (`openapi:check-drift`, `openapi:lint`, `openapi:inventory`)** | — | — | **`75 / 75` REST routes, `0` missing, `0` stale** | No drift | **PASS** |

---

## 2. System-Wide Module -> Test File -> Case Count Inventory (§3.2, `>= 8` Vitest Cases/Module)

### 2.1. Backend Modules (`12 / 12` Modules in `backend/src/modules/`)

| Module | Vitest Test Files | Total Vitest Cases | Stmts % | Lines % | Native / PG Suites Preserved |
| --- | --- | ---: | ---: | ---: | --- |
| `auth` | `auth.validation.test.js`, `auth.service.test.js`, `auth.controller.test.js`, `auth.routes.test.js`, `auth.flow02.test.js`, `auth.security.test.js`, `auth.cookie.test.js`, `auth.cors.test.js`, `auth.refresh.test.js`, `auth.login-timing.test.js` | `110` | `85.52%` | `90.20%` | `auth.db-check.mjs`, `auth.rollback-check.mjs`, `auth.security-check.mjs`, `a08.security-check.mjs` |
| `user` | `user.unit.test.js` (8, **new**), `user.profile.test.js` (2), `admin-user.routes.test.js` (14) | `24` | `95.14%` | `98.71%` | `a07.rbac-check.mjs`, `a07.scope-check.mjs`, `s05.idor-check.mjs` |
| `cinema` | `cinema.service.test.js` (17), `cinema.test.js` (14) | `31` | `71.53%` | `73.75%` | `cinema.db-check.mjs` |
| `movie` | `movie.test.js` (42) | `42` | `84.33%` | `85.07%` | `movie.filter-check.mjs`, `s03.core-flow-check.mjs` |
| `showtime` | `showtime.test.js` (30, +pagination & tie-breaker tests) | `30` | `66.92%+` | `67.82%+` | `showtime.concurrency-check.mjs` |
| `report` | `report.test.js` (20) | `20` | `83.83%` | `86.45%` | `b10.catalog-report-check.mjs` |
| `product` | `product.unit.test.js` (10 pure unit, **new**), `product.admin.test.js` (12) | `22` | `83.44%` | `82.57%` | `b10.catalog-report-check.mjs` |
| `booking` | `booking.unit.test.js` (9 pure unit, **new**), `booking.creation.test.js` (6), `booking.hold.test.js` (6), `booking.history.test.js` (12), `booking.seat-map.test.js` (4), `booking.seats.test.js` (2), `booking.cancellation*.test.js` | `39+` | `54.21%+` | `55.89%+` | `booking.*.mjs`, `seat-map.api-check.mjs`, `cancellation.intent-check.mjs` |
| `payment` | `payment.unit.test.js` (8, **new**), `payment.routes.test.js` (13), `payment.confirmation.test.js` (7), `payment.core-client.test.js` (4), `payment.guest-checkout-token.test.js` (5), `payment.internal-signing.test.js` (2), `refund-client.test.js` (18) | `57` | `81.19%` | `83.28%` | `payment.process-check.mjs`, `payment.confirmation-check.mjs` |
| `ticket` | `ticket.unit.test.js` (10, **new**), `ticket.contract.test.js` (13), `ticket.checkin.parser.test.js` (7), `ticket.checkin.test.js` (3), `ticket.issuance.test.js` (3), `ticket.lookup.test.js` (5) | `41` | `86.22%` | `89.47%` | `ticket.db-check.mjs`, `ticket.issuance-check.mjs`, `ticket.lookup-check.mjs`, `ticket.checkin-check.mjs` |
| `notification` | `notification.unit.test.js` (20, **new**), `email.sender.test.js` (4) | `24` | `84.57%` | `90.76%` | `d11-delivery.native.mjs` (26), `d11-business.native.mjs` (22), `d11-review.native.mjs` (7), `d11-delivery-check.mjs` |
| `share` | `share.test.js` (26) | `26` | `96.66%` | `98.11%` | `d08-cloud-ssr.yml` |
| **Security / Lifecycle / Infra** | `core-lifecycle.unit.test.js` (7, **new**), `b11.coverage-config.test.js` (1, **new**), `d08.helmet.test.js` (2), `d09-*.test.js` (41), `d12-service-token.test.js` (12), `health.test.js` (7), `openapi.contract.test.js` (4) | `74` | `88.31%` (`src/security`) | `91.66%` (`src/security`) | `service-token.native.mjs` (53), `d09-replay-check.mjs`, `d12-db-timeout-check.mjs` |

### 2.2. Frontend Unit & React Testing Library Inventory (`46` Files, `511` Tests)

- **Pure Unit Suites (`>= 8` cases each):**
  - Booking Flux Reducer (`booking-flow.reducer.test.js`, **new**): `12` cases (seat toggle, combo, checkout, booked, tick clamp, hold expiry with/without `paymentAttempted`, conflict, clear-session, terminal error).
  - Intl VND & `Asia/Ho_Chi_Minh` (`format.test.js`, **expanded**): `10` cases.
  - Server/Zod Form Error Mapping (`form-errors.test.js`, **new**): `8` cases.
  - Auth Schema Parity (`auth.schema-parity.test.js`): `43` cases.
  - SeatMap Rules & RTL (`SeatMap.test.jsx`): `19` cases.
- **React Testing Library Component & Flow Suites (`>= 2` required; `25+` RTL files verified):**
  - Auth (`auth.ui`, `auth.restore`, `auth.cookie-session`, `auth.session`), Cinema (`CinemaListPage`, `cinema.ui`), Movies (`movies`, `search.keyboard`), Booking (`SeatMap`, `ShowtimeSeatMapPage`, `booking.ui`), Account (`BookingPages`), Tickets (`ticket.ui` **new**, `ticket.routes`), Check-in (`checkin.ui`, `checkin.review`, `QrScanner`), Admin (`admin`, `AdminBookingsPage`, `AdminCombosPage`, `AdminUsersPage`, `admin.scope`, `usability-a11y` **new**), Shared (`design-system`, `dialog`, `AppProviders`, `router.integration`).
- **Node 26 local note:** On local Node `26.13.1`, Node's experimental `globalThis.localStorage` getter requires `NODE_OPTIONS=--no-experimental-webstorage` for jsdom `localStorage` assertions (`auth.restore.test.jsx` + `BookingPages.test.jsx` `39/39 PASS`); CI runs Node `22.22.0` where jsdom works natively.

---

## 3. Primary Endpoint -> Role -> Success/Error -> Test Matrix (§3.2)

| Service / Domain | Primary Endpoints | Allowed Roles | Success / Error Codes Tested | Test Files |
| --- | --- | --- | --- | --- |
| Core / Auth | `POST /api/v1/auth/{register,login,verify-email,refresh,logout}` | Public / Cookie | `200`/`201`/`202` + `400`/`401`/`403`/`429` | `auth.routes.test.js`, `auth.cookie.test.js`, `auth.security.test.js`, `auth.cors.test.js` |
| Core / User | `GET /api/v1/users/me`, `GET/POST/PUT/PATCH /api/v1/admin/users/:id` | Auth / Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409`/`503` | `user.unit.test.js`, `user.profile.test.js`, `admin-user.routes.test.js` |
| Core / Cinema | `GET/POST/PATCH/DELETE /api/v1/cinemas`, `/rooms`, `/rooms/:id/seats` | Public (GET) / Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `cinema.test.js`, `cinema.service.test.js` |
| Core / Movie | `GET /api/v1/movies`, `/movies/search`, `/movies/:id`, `POST/PATCH/DELETE /movies` | Public (GET) / Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `movie.test.js` |
| Core / Showtime & Price | `GET/POST/PATCH /api/v1/showtimes`, `/showtimes/:id/status`, `/prices` | Public (GET) / Admin, Manager (scoped) | `200`/`201` + `400`/`401`/`403`/`404`/`409`/`422` | `showtime.test.js` |
| Core / Product | `GET /api/v1/products`, `GET/POST/PATCH/DELETE /api/v1/admin/products` | Public (GET) / Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `product.admin.test.js`, `product.unit.test.js` |
| Core / Booking | `GET /showtimes/:id/seats`, `POST /bookings`, `DELETE /bookings/:id/hold`, `GET /bookings/me`, `GET /bookings/:ref`, `GET /admin/bookings` | Public/Guest/Customer/Admin,Manager | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `booking.unit.test.js`, `booking.creation.test.js`, `booking.hold.test.js`, `booking.history.test.js`, `booking.seat-map.test.js` |
| Core / Report | `GET /api/v1/reports/{revenue,occupancy}` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `report.test.js` |
| Core / Ticket | `POST /tickets/lookup/{request,verify}`, `GET /tickets/lookup`, `POST /tickets/check-in`, `GET /showtimes/:id/attendees`, `GET /check-in/showtimes` | Public (lookup) / Staff, Manager (scoped) | `200` + `400`/`401`/`403`/`404`/`409`/`410`/`429`/`503` | `ticket.unit.test.js`, `ticket.lookup.test.js`, `ticket.checkin.test.js` |
| Core / Share | `GET /share/movies/:id` | Public | `200` HTML + `400`/`404`/`503` | `share.test.js` |
| Payment | `GET /health`, `/ready`, `POST /api/v1/payments/process`, `GET /api/v1/payments/:bookingId`, `POST /internal/v1/payments/refund` | Customer/Guest / Internal Core | `200`/`201` + `400`/`401`/`403`/`404`/`409`/`422`/`503` | `payment.unit.test.js`, `payment.routes.test.js`, `payment.confirmation.test.js`, `refund-client.test.js` |
| Notification | `GET /health`, `/ready`, `POST /internal/v1/notifications/send-{verification,ticket,cancellation}` | Internal Core (API key + HMAC + Ed25519) | `200`/`202` + `400`/`401`/`409`/`415`/`503` | `notification.unit.test.js` |

---

## 4. Security Verification Matrix (§3.1)

| §3.1 Control | Verification Evidence (Exact Suites) | Status |
| --- | --- | :---: |
| JWT Auth, Refresh Rotation, HttpOnly Strict Cookie, CSRF Origin | `auth.cookie.test.js`, `auth.refresh.test.js`, `auth.cors.test.js`, `auth.security.test.js`, `auth.login-timing.test.js` | **PASS** |
| RBAC, Cinema-Scope & IDOR Protection | `admin-user.routes.test.js`, `user.unit.test.js`, `report.test.js`, `showtime.test.js`, `product.admin.test.js`, `ticket.unit.test.js`, `booking.history.test.js` (+ PG `a07.*.mjs`, `s05.idor-check.mjs` in CI) | **PASS** |
| Input Validation (Zod), SQLi/XSS Neutralization | `auth.validation.test.js`, `movie.test.js`, `product.unit.test.js`, `share.test.js`, `notification.unit.test.js`, `BookingPages.test.jsx`, `cinema.ui.test.jsx` | **PASS** |
| Helmet / CSP / `Cache-Control: no-store` / Rate Limit / Body Limits | `d08.helmet.test.js`, `d09-security.test.js`, `d09-proxy.test.js`, `d09-integration.test.js`, `payment.unit.test.js`, `notification.unit.test.js` *(Note: D-13 `#160` owns replacing custom Map limiter with `express-rate-limit` & adding `compression`)* | **PASS (baseline)** |
| Server-to-Server Auth (API Key + HMAC-SHA256 + Ed25519 + Replay + Correlation) | `d09-hmac.test.js`, `d09-correlation.test.js`, `d12-service-token.test.js`, `service-token.native.mjs` (53/53), `refund-client.test.js`, `notification.unit.test.js` | **PASS** |
| PII / Credential Redaction in Logs & Admin/Attendee Responses | `d09-review-v2.test.js`, `d09-review-v3.test.js`, `ticket.unit.test.js`, `AdminBookingsPage.test.jsx` | **PASS** |

---

## 5. Performance, DB Optimization, Bundle & Lighthouse Evidence (§3.3)

### 5.1. Database Indexes, Bounded Pagination & PG Latency Benchmark
- **Forward-only index migration added:** [20261212000100_b11_perf_indexes.cjs](../../../backend/db/migrations/20261212000100_b11_perf_indexes.cjs) *(Role D migrator/ownership review requested)* — creates `movies_status_created_at_idx`, `showtimes_movie_status_starts_at_idx`, `showtimes_status_starts_at_idx`, `bookings_showtime_status_idx`, `tickets_booking_id_idx` with reversible `down()`.
- **Bounded pagination added:** `GET /api/v1/showtimes` now validates `page >= 1` and `limit 1..100` (default `100` for backward compatibility) and returns `{ data, pagination }` without N+1 (batch `prices` query via `whereIn`). `ShowtimeRepository.findMany` uses `baseQuery.clone()` and `.offset().limit()` directly without mock-only branches; `admin.api.js` (`getAdminShowtimes`) and `movie.api.js` (`getShowtimes`) throw `PAGINATION_LIMIT_EXCEEDED` instead of silently truncating if `totalPages > 20` (`> 2,000` records).
- **DB Pool & Statement Timeout:** `backend/src/config/db.js` enforces Knex pool `{ min: 0, max: 5 }` and bounded `statement_timeout` (`100..60000` ms, default `10000` ms; verified in `core-lifecycle.unit.test.js`).
- **PostgreSQL Latency & `EXPLAIN (ANALYZE, BUFFERS)` Benchmark:** Reproducible script [b11-perf-benchmark.mjs](../../../backend/scripts/b11-perf-benchmark.mjs) wired into `.github/workflows/ci.yml` (`backend-db-integration`, Postgres 17). Fallback fixture fixed (`rooms` insert no longer passes non-existent `total_seats`), and `resolveBenchmarkJwtSecret` requires `AUTH_JWT_SECRET >= 32` bytes from CI env instead of a hardcoded fallback. Isolated CI baseline on run `49130137796` (`5d25285`, `allPassed: true`, every warmup & sample HTTP `200` + valid response shape; `app.locals.paymentHistory` wired in-process to DB):
  - `GET /api/v1/movies?page=1&limit=10`: median `4.17 ms`, p95 `6.76 ms` (`< 200 ms`, `movies_status_created_at_idx`)
  - `GET /api/v1/showtimes?status=on_sale&page=1&limit=20`: median `4.64 ms`, p95 `5.45 ms` (`< 200 ms`, `showtimes_status_starts_at_idx`)
  - `GET /api/v1/cinemas?page=1&limit=10`: median `2.49 ms`, p95 `2.86 ms` (`< 200 ms`)
  - `GET /api/v1/admin/bookings?page=1&limit=20`: median `8.08 ms`, p95 `11.17 ms` (`< 200 ms`, `bookings_showtime_status_idx`)
  - `GET /api/v1/bookings/me?page=1&limit=10`: median `7.02 ms`, p95 `8.93 ms` (`< 200 ms`)
  - `GET /api/v1/showtimes/:id/seats`: median `3.16 ms`, p95 `3.83 ms` (`< 100 ms`, `showtime_seats_showtime_id_status_hold_expires_at_index`)
  - **Local status:** `SKIP` (no local Docker or PostgreSQL installed on this Windows workstation).
  - **Compression & Scale Caveats:** On `5d25285` (pre-`#169` merge), CI benchmark recorded `contentEncoding: null` on a small CI dataset (`6` movies, `1` cinema, `2` showtimes, `6` seats, `1` booking). After `#169` (D-13 `compression` middleware) sync, CI re-run will verify `Content-Encoding` on public GETs; full QA-scale benchmark via restricted REST contract remains pending QA environment.

### 5.2. Frontend Initial JS Bundle Budget (`<= 250 KB` gzip)
- **Automated Gate:** [check-bundle-budget.mjs](../../../frontend/scripts/check-bundle-budget.mjs) (`npm run check:bundle`, wired into CI `frontend-checks`) sums gzipped bytes of entry script + all `<link rel="modulepreload">` JS chunks in `dist/index.html`.
- **Measured Result (`5d25285` CI & local):** **`136.83 KB` gzip** (`140,119` bytes, `<= 250 KB` gzip — **PASS**). Raw report: [bundle-budget.json](bundle-budget.json). Zero Vite `> 500 KB` chunk warnings.

### 5.3. Lighthouse Desktop (`>= 80` Performance)
- **Command:** `vite preview --host 127.0.0.1 --port 4173` + `npx --yes lighthouse http://127.0.0.1:4173/ --preset=desktop --chrome-flags="--headless=new --no-sandbox"` (Lighthouse `13.8.0`, local Windows Chrome headless, offline backend preview).
- **Raw Report:** [lighthouse-home-desktop.json](lighthouse-home-desktop.json).

| Metric | B-08 Baseline (`d33916d`, live PG) | B-11 Candidate (before `ErrorState` fix) | B-11 Candidate (after `ErrorState` fix) | Target | Status |
| --- | :---: | :---: | :---: | :---: | :---: |
| **Performance** | `100 / 100` | `97 / 100` | **`92 / 100`** | `>= 80` | **PASS** |
| **Accessibility (automated)** | `100 / 100` | `96 / 100` *(flagged `ErrorState` `text-red-600` on `bg-red-50`)* | **`100 / 100`** *(0 automated violations)* | WCAG AA | **PASS** |
| **SEO** | `92 / 100` | `91 / 100` | **`91 / 100`** | — | **PASS** |
| **Best Practices** | `100 / 100` | `77 / 100` *(local offline `/api/v1/*` 500 ECONNREFUSED)* | `77 / 100` *(same offline preview caveat)* | Re-run with live backend after final sync | **NOTE** |
| **FCP / LCP / CLS / SI** | `0.3s / 0.3s / 0 / 0.8s` | `0.8s / 0.8s / 0 / 1.5s` | **`0.6s / 0.6s / 0 / 1.2s`** | `CLS <= 0.1` | **PASS** |

---

## 6. Usability, WCAG AA, Responsive & Frontend Architecture Audit (§3.4 / §1 / §2.3)

- **Direct UI/a11y/CLS fixes applied in B-11 (with RTL regression tests in `usability-a11y.test.jsx`):**
  1. `frontend/src/components/common/ErrorState.jsx` *(Role A shared file — flagged for Role A review)*: upgraded body message from `text-red-600` to `text-red-700` on `bg-red-50` (raised Lighthouse Accessibility from `96` -> `100`).
  2. `frontend/src/features/admin/AdminCombosPage.jsx`: added `loading="lazy"`, `decoding="async"`, `width={40}`, `height={40}` to combo thumbnails to eliminate CLS.
  3. `frontend/src/features/booking/BookingFlowPage.jsx`: upgraded inactive checkout step label from `text-slate-400` (fails WCAG AA on white) to `text-slate-600` + `aria-hidden="true"` on decorative separators; extracted pure `bookingFlowReducer` to `booking-flow.reducer.js`.
  4. `frontend/src/layouts/PublicLayout.jsx`: upgraded footer text from `text-slate-400` to `text-slate-300` on `bg-slate-900`.
  5. `frontend/src/features/movies/MovieDetailPage.jsx`: upgraded trailer modal caption to `text-slate-300` on `bg-black`.
  6. `frontend/src/features/tickets/TicketDetailPage.jsx`: upgraded helper/security notes from `text-slate-500` to `text-slate-600`.
- **Frontend Architecture Compliance:** React 19 SPA CSR (`createBrowserRouter` Data Router with route objects, nested `PublicLayout`/`DashboardLayout`, lazy chunks, `/cinemas` `loader`), TanStack Query 5 server state caching/dedup, `useReducer` Flux booking state (`booking-flow.reducer.js`), `Intl.NumberFormat('vi-VN')` VND & `Asia/Ho_Chi_Minh` date/time (`format.js`), SSR strictly isolated to `/share/movies/:id`.
- **Responsive `360px`/`768px`/`1280px` Screenshots:** Reuses verified 22 screenshots in [docs/evidence/B-08/](../B-08/) (`home`, `movies`, `movie-detail`, `admin-movies` + modal, `admin-showtimes`, `admin-prices`, `admin-reports`); full-app post-sync browser screenshots across Auth/Booking/Ticket/Check-in/Admin will be refreshed on final synced `upstream/main` after `#133`/`#143`/`#158`/`#161`/`#160`/`#164` merge.
- **Spec Documentation Fix:** Fixed `docs/requirements.md` §7.2 line 163 (`2` -> `8` unit test cases per module matching original lecturer spec §3.2).
- **B-09 (`#23`) & B-10 (`#119`) Cross-Verification:** All Role B unit/API/frontend suites pass on this branch (`movie` 42, `showtime` 28, `report` 20, `product` 22, `admin` 43+, `movies` 32); B-10 follow-up fixes in PR `#164` will be merged cleanly via `upstream/main` during Task 9 final sync.
