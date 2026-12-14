# B-11 System-Wide Testing, Coverage, Performance & Usability Evidence (Issue `#159`)

> **Status:** `IN REVIEW — FOLLOW-UPS ADDRESSED (PR #165)` — Synced with `upstream/main` (`7a00a8e`, including `#133`, `#143`, `#158`, `#161`, `#164`, `#166`, `#169`, `#170`, `#172`, `#173`, `#174`).
> **Owner:** Role B (`@ntnghia1612`)
> **Synced `upstream/main` SHA:** `7a00a8e` (previous syncs: `579116f`, `b63ed9a`; historical baseline: `e363473`)
> **Related Issues / PRs:** `#159` (primary), `#165` (this PR), `#23` (B-09), `#119`/`#164` (B-10), `#168`/`#173` (B-12), `#32`/`#175` (C-09), `#42`/`#99` (D-10), `#47` (S-05), `#123` (S-07), `#158`/`#170` (A-16), `#160`/`#169`/`#172` (D-13), `#161` (D-11/D-12), `#166` (D-12 audit).

---

## 1. Backend Coverage Before / After (`services/api` & Broad `backend/src`)

- **Broad Scope (`npm run test:coverage`):** `vitest.config.js` (`provider: 'v8'`, `include: ['src/**/*.js']`, `exclude: ['src/server.js']`, `thresholds: { statements: 60, lines: 60 }`).
- **D-13 `services/api` Denominator (`npm run test:coverage:services-api:threshold`):** `include: ['src/*app.js', 'src/modules/**/*.{service,controller,routes}.js', 'src/modules/notification/**/*.js']`, `thresholds: { lines: 60 }`.

| Metric | Baseline (`e363473`) | Broad `backend/src` (`928e881` CI, test-merge `a21514a`) | D-13 `services/api` (`928e881` CI) | D-13 `services/api` (post-`7a00a8e` local `--maxWorkers=1`) | Spec §3.2 Target | Result |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| **Statements** | `54.82%` | `71.89%` | `74.17%` | **`75.40%`** (`2821/3741`) | `>= 60%` (CI gate) | **PASS** |
| **Branches** | `48.48%` | `65.98%` | `62.88%` | **`64.55%`** (`1743/2700`) | `>= 60%` | **PASS** |
| **Functions** | `57.55%` | `76.09%` | `82.39%` | **`84.11%`** (`540/642`) | `>= 60%` | **PASS** |
| **Lines** | `57.87%` | `73.80%` | `75.50%` | **`76.46%`** (`2485/3250`) | `>= 60%` (CI gate) | **PASS** |
| **Vitest Suites / Tests** | `47 files / 478 tests` | `81 files / 1246 tests` | `81 files / 1246 tests` | **`84 files / 1303 tests`** *(note: under 2-worker Windows CPU load `auth.config-production.test.js` timed out at 5s; standalone `27/27 PASS` & `--maxWorkers=1` `84/84` PASS)* | 0 failures | **PASS (CI re-run pending)** |
| **Native `node:test`** | `26 + 53` | `26/26 PASS` + `53/53 PASS` | `26/26 PASS` + `53/53 PASS` | **`26/26 PASS` (`test:d11`) + `53/53 PASS` (`service-token.native.mjs`)** | Preserved | **PASS** |
| **OpenAPI 3.1 (`openapi:lint`, `openapi:inventory`)** | — | `75 / 75` routes, `0` missing, `0` stale | `75 / 75` routes | **`75 / 75` REST routes (+ `GET /share/movies/{}`), `0` missing, `0` stale** *(tracked manifest `sourceSha256` matches Linux LF `11023a46...`)* | No drift | **PASS** |

---

## 2. Pure Unit Test Case Map (§3.2, `>= 8` Pure Unit Cases per Module)

> Counts below list **strictly pure unit cases** (no Supertest HTTP, no native `node:test`, no PostgreSQL integration). Preserved HTTP/native/PG suites are listed separately in Section 3.

### 2.1. Backend Modules (`12 / 12` Modules in `backend/src/modules/`)

| Module | Pure Unit Test Files | Pure Unit Cases | Verified Case IDs / Exact Test Names |
| --- | --- | ---: | --- |
| `auth` | `auth.validation.test.js` (`21`), `auth.service.test.js` (`30`) | `51` | `auth.validation.test.js`: `normalises the email`, `accepts an email of 254 characters and rejects 255`, `register password of %i characters` (`4`), `login password of %i characters` (`3`), `rejects weak password %s` (`3`), `rejects a non-email value` (`4`), `rejects an invalid verification password` (`4`), `requires a six-digit code and a UUID session user`; plus `auth.service.test.js`: `rejects login after valid credentials when email is unverified`, `delivers the verification code but stores only its hash`, `sends a notice, not a code, to a verified owner...`, `verifies email with the correct code hash and password`, `returns AUTH_NOT_CONFIGURED without inserting a refresh session...` (`30` pure unit cases total). |
| `user` | `user.unit.test.js` (`describe('user.schema pure unit tests (no HTTP)')`) | `8` | `U1` (`updateSchema accepts valid staff/manager role with unique cinemaIds`), `U2` (`updateSchema rejects case-insensitive duplicate cinemaIds and non-empty cinemaIds for customer/admin`), `U3` (`updateSchema enforces strict keys and valid role enum`), `U4` (`createStaffSchema validates registration constraints and rejects duplicate cinemaIds`), `U5` (`createStaffSchema rejects weak passwords and unexpected extra properties`), `U6` (`patchSchema accepts partial role or cinemaIds and rejects empty or unknown-key payloads`), `U7` (`userIdSchema validates strict UUID format`), `U8` (`listQuerySchema defaults page to 1 and clamps out-of-range page numbers to 1..100000`). |
| `cinema` | `cinema.service.test.js` | `17` | `CinemaService` pure unit suite (`17` cases across `describe('CinemaService')`, `it.each` cinema/room/seat validation, reciprocal couple pair IDs, `RESOURCE_IN_USE` conflict mapping, transactional seat replacement rollback). |
| `movie` | `movie.test.js` (`Movie Schema Validation`, `Movie Mapper`, `MovieService domain logic`, `Vietnam Timezone`) | `15` | Schema (`5`): `validates listMoviesQuerySchema defaults and fields`, `validates searchMoviesQuerySchema`, `validates movieIdParamSchema UUID`, `validates createMovieSchema constraints`, `validates updateMovieSchema allows partial updates`; Mapper (`3`): `maps db row to camelCase DTO correctly`, `formats Date release_date using Asia/Ho_Chi_Minh timezone without shift`, `maps camelCase DTO to snake_case db columns`; Service (`6`): `lists movies with pagination metadata`, `searches movies for autocomplete suggestions`, `gets movie detail with attached showtimes`, `throws 404 RESOURCE_NOT_FOUND when movie does not exist`, `creates, updates and deletes a movie`, `rejects deleting a movie that still has showtimes with 409 RESOURCE_IN_USE`; TZ (`1`): `computes half-open UTC bounds for Asia/Ho_Chi_Minh calendar dates and rejects invalid dates`. |
| `showtime` | `showtime.test.js` (`Showtime & Price Schema Validation`, `Showtime & Price Mappers`, `ShowtimeService Domain Logic`) | `14` | Schema (`5`): `validates listShowtimesQuerySchema defaults`, `validates showtimeIdParamSchema`, `validates createShowtimeSchema constraints`, `validates updateShowtimeSchema & updateShowtimeStatusSchema`, `validates createPriceSchema & updatePriceSchema`; Mappers (`2`): `maps showtime and prices to DTOs`, `maps price row to DTO`; Service (`7`): `throws 404 if movie or room does not exist when creating showtime`, `rejects conflicting showtime in same room within 15min cleaning buffer with 409 SHOWTIME_OVERLAP`, `successfully creates showtime when scheduled after cleaning buffer (16:20)`, `updates showtime status step-by-step and updates price`, `enforces strict status transition flow draft -> on_sale -> started -> completed`, `prevents double-booking when concurrent requests schedule overlapping showtimes in the same room`, `validates movie and room existence on updateShowtime and blocks room change when on_sale or seats are held/sold`. |
| `report` | `report.test.js` (`Report Schema Validation`, `ReportService Domain Logic & RBAC`) | `10` | Schema (`2`): `validates revenueReportQuerySchema valid and invalid filters`, `validates occupancyReportQuerySchema`; Service (`8`): `calculates revenue summary and breakdowns correctly`, `groups revenue byDate in Asia/Ho_Chi_Minh (UTC+7) around midnight boundaries`, `sorts revenue byDate chronologically even if repository returns unordered rows`, `calculates occupancy percentage correctly across showtimes, cinema and movie`, `rejects manager accessing another cinema with 403 FORBIDDEN_CINEMA_SCOPE`, `automatically defaults manager scope to their assigned cinema`, `scopes both reports to all assignments or an explicit cinema`, `rejects missing scope or unassigned manager (never defaults to admin)`. |
| `product` | `product.unit.test.js` | `10` | Cases `1`–`10`: `1. maps DB product rows cleanly in toAdminProductDto...`, `2. handles nullable image/description, invalid date strings, and is_active=false...`, `3. lists admin products with exact pagination metadata...`, `4. creates a product converting camelCase DTO to snake_case DB payload...`, `5. updates only provided partial fields and throws 404...`, `6. deletes an unused product cleanly...`, `7. refuses to delete a product already referenced in bookings (409 RESOURCE_IN_USE)...`, `8. translates PostgreSQL FK violation 23503...`, `9. rejects deleting a nonexistent product with 404...`, `10. enforces strict query, param, create, and update Zod bounds...`. |
| `booking` | `booking.unit.test.js` (`8` pure unit) + `booking.cancellation.test.js` (`5` pure unit) | `13` | `booking.unit.test.js`: `returns duplicate confirmed/cancelled payment results...`, `validates applyPaymentResult inputs...`, `applies failed payment by cancelling booking...`, `validates getPaymentEligibility ownership...`, `returns seat map array from SeatMapService and throws 404...`, `validates createBookingSchema and rejects duplicate seatIds or productIds`, `validates booking query date ranges, referenceCode, and cancelBookingBodySchema`, `validates seat-map showtimeIdParamSchema UUID constraint`; `booking.cancellation.test.js`: `uses the D11 adapter without constructing SMTP...`, `accepts an empty Customer body or a complete Guest OTP body`, `uses the stable payment refund key and maps confirmed refunds`, `treats only explicit REFUND_FAILED as definitive`, `keeps lost refund responses indeterminate`. |
| `payment` | `payment.unit.test.js` (`5` pure unit) + `payment.core-client.test.js` (`4`) + `payment.guest-checkout-token.test.js` (`5`) + `payment.internal-signing.test.js` (`2`) + `payment.cancellation.client.test.js` (`2`) + `refund-client.test.js` (`18`) | `36` | `payment.unit.test.js` (`5`): `processes simulated payment, persists outbox, and confirms with Core`, `rejects duplicate Idempotency-Key...`, `triggers simulated refund when Core rejects confirmation with BOOKING_HOLD_EXPIRED...`, `retrieves customer payment result and rejects invalid UUID / 404 / 503`, `processes internal refunds idempotently and rejects 404/409/422`; plus `payment.core-client.test.js` (`4`), `payment.guest-checkout-token.test.js` (`5`), `payment.internal-signing.test.js` (`2`), `payment.cancellation.client.test.js` (`2`), `refund-client.test.js` (`18`). |
| `ticket` | `ticket.unit.test.js` (`9` pure unit) + `ticket.checkin.parser.test.js` (`5` pure parser cases) | `14` | `ticket.unit.test.js`: `blocks check-in when an active cancellation intent exists...`, `issues tickets idempotently for confirmed bookings...`, `verifies QR tokens cleanly across malformed, missing, used, and valid states`, `rotates QR & manual credentials only for valid tickets...`, `creates cancellation intents, enforces ticket validity, and reconciles refunded payments`, `checks in a valid manual ticket code inside assigned cinema scope`, `rejects invalid input (400), forbidden role/scope (403), missing ticket (404), and already-used/cancelling/draft states (409)`, `lists check-in showtimes and attendees scoped to staff cinema without PII`, `enforces config validation, generic anti-enumeration request, OTP verification, and rate limiting`. |
| `notification` | `notification.unit.test.js` (first 3 `describe` blocks) | `13` | `escapes HTML control characters and rejects unsafe emails`, `renders registration and ticket-lookup verification emails...`, `renders valid and used/cancelled tickets...`, `renders cancellation email with vi-VN VND formatting...`, `validates notification contracts...`, `validates SMTP delivery configuration...`, `sends via injected transport...`, `validates notification secrets and enforces receipt reserve/conflict/finish states`, `validates notification rate limit and drains HTTP server...`, `returns unconfigured ticket mailer when SMTP env is absent`, `signs outgoing notification requests...`, `fails closed on partial Core notification env...`, `verifies freshly issued ticket hashes against DB rows and bounds in-memory dispatcher concurrency`. |
| `share` | `share.unit.test.js` (`8` pure unit, no HTTP) | `8` | `SH1` (`escapeHtml`), `SH2` (`truncateDescription`), `SH3` (`renderMovieSharePage` OpenGraph/Twitter/canonical), `SH4` (`strips non-HTTPS or credential-bearing poster URLs`), `SH5` (`omits canonical for invalid origins and maps all status labels`), `SH6` (`renderShareErrorPage`), `SH7` (`getMovieShareHandler` 400/200 direct unit), `SH8` (`handleShareError` 400/404/500/headersSent direct unit). |

### 2.2. Frontend Unit & React Testing Library Inventory (`47` Files, `518` Tests — post-`7a00a8e`)

- **Pure Unit Suites (`>= 8` cases each):**
  - `booking-flow.reducer.test.js` (`12` cases): seat toggle, combo update, checkout state, booked confirmation, tick clamp, hold expiry with/without `paymentAttempted`, conflict error, clear-session, terminal error.
  - `format.test.js` (`10` cases): `Intl.NumberFormat('vi-VN')` VND currency & `Asia/Ho_Chi_Minh` date/time formatting.
  - `form-errors.test.js` (`8` cases): Zod/backend validation field mapping and fallback messages.
  - `auth.schema-parity.test.js` (`43` cases), `forms.schema-parity.test.js` (`30` cases), `user.schema-parity.test.js` (`35` cases).
  - `SeatMap.test.jsx` (`19` cases): seat map rules, couple pair selection, sold/held exclusion, RTL interaction.
- **React Testing Library Component & Flow Suites (`>= 2` required; `26+` RTL files verified):**
  - Auth (`auth.ui`, `auth.restore`, `auth.cookie-session`, `auth.session`), Cinema (`CinemaListPage`, `cinema.ui`), Movies (`movies`, `movie.xss`, `b12-trailer-poster`, `search.keyboard`), Booking (`SeatMap`, `ShowtimeSeatMapPage`, `booking.ui`), Account (`BookingPages`), Tickets (`ticket.ui`, `TicketDetailPage`, `ticket.routes`), Check-in (`checkin.ui`, `checkin.review`, `QrScanner`), Admin (`admin`, `AdminBookingsPage`, `AdminCombosPage`, `AdminUsersPage`, `admin.scope`, `usability-a11y`), Shared (`design-system`, `dialog`, `AppProviders`, `router.integration`).
- **Node 26 local note:** On local Node `26.13.1`, Node's experimental `globalThis.localStorage` getter requires `NODE_OPTIONS=--no-experimental-webstorage` for jsdom `localStorage` assertions; CI runs Node `22.22.0` where jsdom works natively.

---

## 3. Complete Endpoint Matrix (`75 / 75` REST Operations + `GET /share/movies/:id`)

> Enumerated 1-to-1 against `backend/scripts/d13-route-inventory.mjs` (`restRuntimeCount: 75`, `nonRest: ["GET /share/movies/{}"]`, `missing: []`, `stale: []`).

| Service | Method & Path | Allowed Roles | Success / Error Codes Tested | Exact Test Files & Cases |
| --- | --- | --- | --- | --- |
| Core | `GET /api/v1/health`, `GET /api/v1/ready` | Public | `200` + `503` | `health.test.js` (`GET /api/v1/health`, `GET /api/v1/ready`), `route-authorization-matrix.test.js` |
| Core / Auth | `POST /api/v1/auth/register` | Public | `202` + `400`/`429`/`503` | `auth.routes.test.js`, `d13-response-contract.test.js` (`register`), `route-authorization-matrix.test.js` |
| Core / Auth | `POST /api/v1/auth/verify-email` | Public | `200` + `400`/`401`/`429` | `auth.routes.test.js`, `auth.verify-timing.test.js`, `d13-response-contract.test.js` (`verify-email`) |
| Core / Auth | `POST /api/v1/auth/login` | Public | `200` + `400`/`401`/`403`/`429` | `auth.routes.test.js`, `auth.login-timing.test.js`, `auth.cookie.test.js`, `d13-response-contract.test.js` (`login`) |
| Core / Auth | `POST /api/v1/auth/refresh` | Cookie (`cinema_refresh`) | `200` + `401`/`403` | `auth.refresh.test.js`, `auth.cookie.test.js`, `d13-response-contract.test.js` (`refresh`) |
| Core / Auth | `POST /api/v1/auth/logout` | Cookie / Header | `200` + `401`/`403` | `auth.cookie.test.js`, `auth.cors.test.js`, `d13-response-contract.test.js` (`logout`) |
| Core / Auth | `POST /api/v1/auth/forgot-password` | Public | `202` + `400`/`429`/`503` | `auth.password-reset.test.js`, `d13-response-contract.test.js` (`forgot-password`), `route-authorization-matrix.test.js` |
| Core / Auth | `POST /api/v1/auth/reset-password` | Public (token) | `200` + `400`/`429` | `auth.password-reset.test.js`, `d13-response-contract.test.js` (`reset-password`), `route-authorization-matrix.test.js` |
| Core / User | `GET /api/v1/users/me` | Any signed-in role | `200` + `401`/`503` | `user.profile.test.js`, `user.unit.test.js` (`case 1`), `route-authorization-matrix.test.js` |
| Core / User | `GET /api/v1/admin/users`, `POST /api/v1/admin/users` | Admin | `200`/`201` + `400`/`401`/`403`/`409`/`503` | `admin-user.routes.test.js`, `user.unit.test.js` (`cases 2–5`), `route-authorization-matrix.test.js` |
| Core / User | `PUT /api/v1/admin/users/:id`, `PATCH /api/v1/admin/users/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`503` | `admin-user.routes.test.js`, `user.unit.test.js` (`cases 6–8`), `route-authorization-matrix.test.js` |
| Core / User | `POST /api/v1/admin/users/:id/resend-verification` | Admin | `202` + `400`/`401`/`403`/`404`/`429`/`503` | `auth.resend.test.js` (`enforces admin access, validates IDs, and maps service results`), `route-authorization-matrix.test.js` |
| Core / Cinema | `GET /api/v1/cinemas`, `GET /api/v1/cinemas/:id`, `GET /api/v1/cinemas/:id/rooms`, `GET /api/v1/rooms`, `GET /api/v1/rooms/:id/seats` | Public | `200` + `400`/`404` | `cinema.test.js` (`lists cinemas with pagination`, `serves the legacy rooms query...`, `returns 404 for an unknown cinema`), `route-authorization-matrix.test.js` |
| Core / Cinema | `POST/PATCH/DELETE /api/v1/cinemas`, `POST /api/v1/cinemas/:id/rooms`, `PATCH/DELETE /api/v1/rooms/:id`, `POST/PUT /api/v1/rooms/:id/seats` | Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `cinema.test.js` (`creates a cinema for admin`, `accepts both POST and PUT seat replacement for admins`, `returns 409 when deleting a cinema with rooms`, `returns 400 when replacing seats...`), `route-authorization-matrix.test.js` |
| Core / Movie | `GET /api/v1/movies`, `GET /api/v1/movies/search`, `GET /api/v1/movies/:id` | Public | `200` + `400`/`404` | `movie.test.js` (`Movie HTTP API` & `Admin-only protection`), `route-authorization-matrix.test.js` |
| Core / Movie | `POST/PATCH/DELETE /api/v1/movies` | Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `movie.test.js` (`POST/PATCH/DELETE /api/v1/movies`), `route-authorization-matrix.test.js` |
| Core / Showtime | `GET /api/v1/showtimes`, `GET /api/v1/showtimes/:id`, `GET /api/v1/prices` | Public | `200` + `400`/`404` | `showtime.test.js` (`GET /api/v1/showtimes`, `GET /api/v1/showtimes/:id`, `GET /api/v1/prices`, pagination `limit > 100`), `route-authorization-matrix.test.js` |
| Core / Showtime | `POST/PATCH /api/v1/showtimes`, `PATCH /api/v1/showtimes/:id/status`, `POST/PATCH /api/v1/prices` | Admin, Manager (scoped) | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `showtime.test.js` (`POST/PATCH /showtimes`, `PATCH /status`, `POST/PATCH /prices`, concurrency 409, `enforces JWT authentication, role check, manager cinema scope`), `route-authorization-matrix.test.js` |
| Core / Product | `GET /api/v1/products` | Public | `200` | `booking.unit.test.js`, `d13-compression.test.js`, `route-authorization-matrix.test.js` |
| Core / Product | `GET/POST/PATCH/DELETE /api/v1/admin/products` | Admin | `200`/`201` + `400`/`401`/`403`/`404`/`409`/`413`/`415`/`429`/`503` | `product.admin.test.js`, `d13-response-contract.test.js` (`Role B middleware`), `route-authorization-matrix.test.js` |
| Core / Booking | `GET /api/v1/showtimes/:id/seats` | Public | `200` + `400`/`404` | `booking.seat-map.test.js`, `booking.seats.test.js`, `route-authorization-matrix.test.js` |
| Core / Booking | `POST /api/v1/bookings`, `DELETE /api/v1/bookings/:id/hold` | Guest or Customer | `200`/`201` + `400`/`401`/`403`/`404`/`409` | `booking.creation.test.js`, `booking.hold.test.js`, `booking.unit.test.js`, `d13-response-contract.test.js`, `route-authorization-matrix.test.js` |
| Core / Booking | `POST /api/v1/bookings/:id/cancel` | Guest (OTP) or Customer | `200`/`202` + `400`/`401`/`403`/`404`/`409`/`429`/`503` | `booking.cancellation.routes.test.js`, `route-authorization-matrix.test.js` |
| Core / Booking | `GET /api/v1/bookings/me`, `GET /api/v1/bookings/:referenceCode` | Customer | `200` + `400`/`401`/`403`/`404` | `booking.history.test.js`, `booking.unit.test.js`, `route-authorization-matrix.test.js` |
| Core / Booking | `GET /api/v1/admin/bookings` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `booking.history.test.js` (`allows Admin and Manager but rejects Staff and Customer`), `route-authorization-matrix.test.js` |
| Core / Report | `GET /api/v1/reports/revenue`, `GET /api/v1/reports/occupancy` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `report.test.js` (`Report HTTP API`), `route-authorization-matrix.test.js` |
| Core / Ticket | `POST /api/v1/tickets/lookup/request`, `POST /api/v1/tickets/lookup/verify`, `GET /api/v1/tickets/lookup` | Public | `200`/`202` + `400`/`409`/`410`/`429`/`503` | `ticket.lookup.test.js`, `ticket.unit.test.js`, `route-authorization-matrix.test.js` |
| Core / Ticket | `POST /api/v1/tickets/check-in`, `GET /api/v1/showtimes/:id/attendees`, `GET /api/v1/check-in/showtimes` | Staff, Manager (scoped) | `200` + `400`/`401`/`403`/`404`/`409` | `ticket.checkin.test.js`, `ticket.checkin-limit.test.js`, `ticket.unit.test.js`, `d09-review-v3.test.js`, `route-authorization-matrix.test.js` |
| Core / Internal | `PATCH /internal/v1/bookings/:id/payment-result`, `POST /internal/v1/bookings/:id/payment-access` | Internal Payment (API key + HMAC + Ed25519) | `200` + `400`/`401`/`404`/`409` | `payment.confirmation.test.js`, `d09-hmac.test.js`, `d09-correlation.test.js`, `d12-service-token.test.js` |
| Core / Share (SSR) | `GET /share/movies/:id` | Public | `200` HTML + `400`/`404`/`429`/`500` | `share.test.js` (`GET /share/movies/:id`), `share.unit.test.js` (`SH7`, `SH8`) |
| Payment | `GET /api/v1/health`, `GET /api/v1/ready` | Public | `200` + `503` | `payment.unit.test.js` (`serves /api/v1/health (200), /api/v1/ready (200 / 503)...`) |
| Payment | `POST /api/v1/payments/process`, `GET /api/v1/payments/:bookingId` | Customer / Guest (`process`), Customer (`GET`) | `200`/`201` + `400`/`401`/`403`/`404`/`409`/`429`/`503` | `payment.routes.test.js`, `payment.unit.test.js` |
| Payment / Internal | `POST /internal/v1/payments/refund`, `POST /internal/v1/payments/booking-history`, `POST /internal/v1/payments/cancellation-reservations`, `POST /internal/v1/payments/cancellation-refunds` | Internal Core (API key + HMAC + Ed25519) | `200` + `400`/`401`/`404`/`409`/`415`/`429`/`503` | `payment.unit.test.js` (`POST /internal/v1/payments/refund`, `POST /internal/v1/payments/booking-history`), `payment.routes.test.js` (`limits unauthenticated cancellation attempts`), `d12-refund-evidence-proxy.test.js`, `d13-response-contract.test.js` |
| Notification | `GET /api/v1/health`, `GET /api/v1/ready` | Public | `200` + `503` | `notification.unit.test.js` (`serves /api/v1/health (200) and /api/v1/ready (200 / 503)`) |
| Notification / Internal | `POST /internal/v1/notifications/send-{verification,password-reset,account-exists,ticket,cancellation}` | Internal Core (API key + HMAC + Ed25519) | `202` + `400`/`401`/`409`/`415`/`503` | `notification.unit.test.js` (covers all 5 `send-*` endpoints with `202` + `400`/`401`/`409`/`415`/`503`) |

---

## 4. Security Verification Matrix (§3.1, Post-D-13)

| §3.1 Control | Verification Evidence (Exact Suites) | Status |
| --- | --- | :---: |
| JWT Auth, Refresh Rotation, HttpOnly Strict Cookie, CSRF Origin, Live Role/Version Check | `auth.cookie.test.js`, `auth.refresh.test.js`, `auth.cors.test.js`, `auth.security.test.js`, `auth.login-timing.test.js`, `auth.origin-policy.test.js`, `auth.config-production.test.js` | **PASS** |
| RBAC, Cinema-Scope & IDOR Protection (`315`-case route matrix) | `route-authorization-matrix.test.js`, `admin-user.routes.test.js`, `user.unit.test.js`, `report.test.js`, `showtime.test.js`, `product.admin.test.js`, `ticket.unit.test.js`, `booking.history.test.js` (+ PG `a07.*.mjs`, `s05.idor-check.mjs` in CI) | **PASS** |
| Input Validation (Zod), SQLi/XSS Neutralization & SSR Escape | `auth.validation.test.js`, `shared-validation.test.js`, `movie.test.js`, `product.unit.test.js`, `share.test.js`, `share.unit.test.js`, `notification.unit.test.js`, `movie.xss.test.jsx` | **PASS** |
| Helmet / CSP / `Cache-Control: no-store` / `express-rate-limit` (D-13) / Public-Only Compression (D-13 `#169`/`#172`) | `d08.helmet.test.js`, `d09-security.test.js`, `d09-proxy.test.js`, `d09-integration.test.js`, `d13-rate-limit.test.js`, `d13-compression.test.js`, `payment.unit.test.js`, `notification.unit.test.js` | **PASS** |
| Server-to-Server Auth (API Key + HMAC-SHA256 + Ed25519 + Replay + Correlation) | `d09-hmac.test.js`, `d09-correlation.test.js`, `d12-service-token.test.js`, `service-token.native.mjs` (`53/53`), `refund-client.test.js`, `notification.unit.test.js`, `payment.core-client.test.js`, `payment.internal-signing.test.js` | **PASS** |
| PII / Credential Redaction in Logs & Admin/Attendee Responses | `d09-review-v2.test.js`, `d09-review-v3.test.js`, `ticket.unit.test.js`, `AdminBookingsPage.test.jsx` | **PASS** |

---

## 5. Performance, DB Optimization, Bundle & Lighthouse Evidence (§3.3)

### 5.1. Database Indexes, Migration Verification & Benchmark
- **Index Migration (`20261212000100_b11_perf_indexes.cjs`):** Creates 5 forward-only composite indexes (`movies_status_created_at_idx`, `showtimes_movie_status_starts_at_idx`, `showtimes_status_starts_at_idx`, `bookings_showtime_status_idx`, `tickets_booking_id_idx`) with symmetric `down()`.
  - **Role D Migrator Verification (`IC_kwDOVqNeBs8AAAAByZFxOg`, run against `928e881`):** Clean/upgrade/rollback/reapply **PASS**; all 5 indexes confirmed with correct ownership, zero duplicate definitions, and preserved data/ACLs.
- **Role D QA-Scale Benchmark via Restricted Payment REST (`49138920231`, `928e881`):**
  - Dataset: `150` movies, `300` showtimes, `14,400` `showtime_seats`, `300` bookings over actual restricted Payment REST contract.
  - Result: **6/6 endpoints PASS** (list max p95 `10.86 ms < 200 ms`, seat map p95 `6.28 ms < 100 ms`).
- **Isolated CI Loopback Baseline (`backend/scripts/b11-perf-benchmark.mjs`):**
  - Runs Core in-process (`paymentHistoryMode: 'in-process-isolated-db'`; **isolated baseline only**, distinct from Role D's restricted REST QA benchmark above).
  - Updated in latest B-11 commit:
    1. Asserts `Array.isArray(b?.data) && b.data.length >= 1` on `/api/v1/admin/bookings` and `/api/v1/bookings/me`.
    2. Adds `verifyCompressionBoundary()` verifying positive D-13 `gzip` (`>= 1024` bytes) on anonymous `/api/v1/movies` and negative (`contentEncoding: null`) on authenticated `/api/v1/movies`, `/api/v1/bookings/me`, and `/api/v1/showtimes/:id/seats`.
    3. Executes `EXPLAIN (ANALYZE, BUFFERS)` against the actual repository hot queries (`movies_list`, `showtimes_on_sale`, `bookings_admin_list`, `bookings_by_showtime`, `seat_map_by_showtime`, `tickets_by_booking`) + `pg_indexes` inventory.
    4. Removes `B11_BENCH_ALLOW_NON_TEST_DB=1` bypass and narrows non-test DB access to explicit `B11_BENCH_ISOLATED_QA_DB` matching `/(qa|bench|sandbox|ci)/i` (never `prod`/`production`/`staging`).
  - **Local PostgreSQL Status:** `SKIP` (no local Docker or PostgreSQL installed on this Windows workstation; CI `backend-db-integration` re-run pending push).

### 5.2. Frontend Initial JS Bundle Budget (`<= 250 KB` gzip)
- **Automated Gate:** [check-bundle-budget.mjs](../../../frontend/scripts/check-bundle-budget.mjs) (`npm run check:bundle`) collects entry `<script type="module">`, `<link rel="modulepreload">`, and recursively traverses static ES `import` dependencies in `dist/assets/*.js`.
- **Measured Result (post-`7a00a8e` sync, `8395a63`):** **`137.57 KB` gzip** (`140,871` bytes / `438.28 KB` raw across `6` chunks `<= 250 KB` gzip — **PASS**). Raw report: [bundle-budget.json](bundle-budget.json).
- **Chrome Cold-Cache Network Cross-Check (`vite preview` `/` with `Network.setCacheDisabled(true)`):** Confirmed exact `6` first-party JS files fetched on `/` totaling **`140,871` bytes gzip (`137.57 KB`)** — zero extra uncounted dynamic chunks loaded on `/`.

### 5.3. Lighthouse Desktop & Responsive / WCAG AA UI Evidence
- **Historical Offline Preview (`docs/evidence/B-11/lighthouse-home-desktop.json`, `2026-12-12`):**
  - Ran `vite preview` + Lighthouse `13.8.0` Desktop **without live backend** (`/api/v1/health` and `/api/v1/movies` returned `502`, external security script injected in local browser).
  - Recorded **Performance `92/100`**, **Accessibility `100/100`**, **CLS `0`**, **Best Practices `77/100`** (due to offline `502`s).
  - **Caveat:** Kept strictly as **historical offline preview evidence**; NOT claimed as final live-backend or full-app WCAG AA sign-off.
- **Live-Backend Lighthouse & Full-App Post-Sync Screenshots (`Auth`, `Booking`, `Ticket`, `Check-in`, `Admin`):** **`PENDING`** (cannot run live PostgreSQL + Core/Payment/Notification stack on local Windows without Docker/PostgreSQL; requires QA/Compose run on final candidate; note B-08 baseline screenshots live in [docs/evidence/B-08/](../B-08/) and B-12 live catalog screenshots live in [docs/evidence/B-12/](../B-12/)).

---

## 6. Usability, WCAG AA, Responsive & Frontend Architecture Audit (§3.4 / §1 / §2.3)

- **Direct UI/a11y/CLS fixes applied in B-11 (with RTL regression tests in `usability-a11y.test.jsx`):**
  1. `frontend/src/components/common/ErrorState.jsx` *(Role A shared file)*: `text-red-600` -> `text-red-700` on `bg-red-50`.
  2. `frontend/src/features/admin/AdminCombosPage.jsx`: added `loading="lazy"`, `decoding="async"`, `width={40}`, `height={40}` to combo thumbnails.
  3. `frontend/src/features/booking/BookingFlowPage.jsx`: `text-slate-400` -> `text-slate-600` on inactive checkout steps + `aria-hidden="true"` on separators; extracted `booking-flow.reducer.js`.
  4. `frontend/src/layouts/PublicLayout.jsx`: `text-slate-400` -> `text-slate-300` on `bg-slate-900`.
  5. `frontend/src/features/movies/MovieDetailPage.jsx`: preserved B-12 trailer/demo modal while keeping `text-slate-300` on `bg-black` fallback text.
  6. `frontend/src/features/tickets/TicketDetailPage.jsx`: `text-slate-500` -> `text-slate-600` on helper/security notes.
- **Spec Documentation Fix:** Updated `docs/requirements.md` §7.2 (`2` -> `8` unit test cases per module matching §3.2).
