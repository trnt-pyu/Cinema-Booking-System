# B-11 System-Wide Testing, Coverage, Performance & Usability Evidence (Issue `#159`)

> **Status:** `READY FOR RE-REVIEW (PR #165)` — Synced with `upstream/main` (`7a00a8e`, including `#133`, `#143`, `#158`, `#161`, `#164`, `#166`, `#169`, `#170`, `#172`, `#173`, `#174`). All `20/20` CI checks PASS on `056b376` (test-merge `ad3f6d9`), including live-backend Lighthouse Desktop (`100/100/100/92`) and `47/47` live Chrome CDP responsive/usability checks.
> **Owner:** Role B (`@ntnghia1612`)
> **Synced `upstream/main` SHA:** `7a00a8e` (previous syncs: `579116f`, `b63ed9a`; historical baseline: `e363473`)
> **Verified CI Run (`056b376` / merge `ad3f6d9`):** [CI Run `49272221676`](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49272221676) | [D13 Run `49272221748`](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49272221748)
> **Related Issues / PRs:** `#159` (primary), `#165` (this PR), `#23` (B-09), `#119`/`#164` (B-10), `#168`/`#173` (B-12), `#32`/`#175` (C-09), `#42`/`#99` (D-10), `#47` (S-05), `#123` (S-07), `#158`/`#170` (A-16), `#160`/`#169`/`#172` (D-13), `#161` (D-11/D-12), `#166` (D-12 audit).

---

## 1. Backend Coverage Before / After (`services/api` & Broad `backend/src`)

- **Broad Scope (`npm run test:coverage` / `npm run test:coverage:report`):** `vitest.config.js` (`provider: 'v8'`, `include: ['src/**/*.js']`, `exclude: ['src/server.js']`, `thresholds: { statements: 60, lines: 60 }`).
- **D-13 `services/api` Denominator (`npm run test:coverage:services-api` / `test:coverage:services-api:threshold`):** `include: ['src/*app.js', 'src/modules/**/*.{service,controller,routes}.js', 'src/modules/notification/**/*.js']` (enforces `vitest.config.js` `statements >= 60, lines >= 60`; `test:coverage:services-api:threshold` additionally passes `--coverage.thresholds.lines=60`).

| Metric | Baseline (`e363473`) | Broad `backend/src` (`056b376` CI `ad3f6d9`) | D-13 `services/api` (`056b376` CI `ad3f6d9`) | Spec §3.2 Target | Result |
| --- | ---: | ---: | ---: | ---: | :---: |
| **Statements** | `54.82%` | **`72.73%`** (`4055/5575`) | **`75.40%`** (`2821/3741`) | `>= 60%` (CI gate) | **PASS** |
| **Branches** | `48.48%` | **`67.04%`** (`2913/4345`) | **`64.55%`** (`1743/2700`) | `>= 60%` | **PASS** |
| **Functions** | `57.55%` | **`77.21%`** (`827/1071`) | **`84.11%`** (`540/642`) | `>= 60%` | **PASS** |
| **Lines** | `57.87%` | **`74.45%`** (`3559/4780`) | **`76.46%`** (`2485/3250`) | `>= 60%` (CI gate) | **PASS** |
| **Vitest Suites / Tests** | `47 files / 478 tests` | **`84 files / 1303 tests` PASS** | **`84 files / 1303 tests` PASS** | 0 failures | **PASS** |
| **Native `node:test`** | `26 + 53` | **`26/26` (`test:d11`) + `53/53` (`service-token.native.mjs`)** | **`26/26` + `53/53`** | Preserved | **PASS** |
| **OpenAPI 3.1 (`openapi:lint`, `openapi:inventory`, `openapi:check-drift`)** | — | **`75 / 75` REST routes (+ `GET /share/movies/{}`), `0` missing, `0` stale** | **`75 / 75` REST routes, `0` drift** | No drift | **PASS** |

---

## 2. Pure Unit Test Case Map (§3.2, `>= 8` Pure Unit Cases per Module)

> Counts below list **strictly pure unit cases** (no Supertest HTTP, no native `node:test`, no PostgreSQL integration). Preserved HTTP/native/PG suites are mapped individually in Section 3.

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

### 2.2. Frontend Unit & React Testing Library Inventory (`47` Files, `518` Tests)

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

> Every single operation enumerated 1-to-1 against `backend/scripts/d13-route-inventory.mjs` (`restRuntimeCount: 75`, `nonRest: ["GET /share/movies/{}"]`, `missing: []`, `stale: []`).

| # | Service | Method & Path | Allowed Roles | Success / Error Codes Tested | Exact Test File & Cases |
| --: | --- | --- | --- | --- | --- |
| 1 | Core | `GET /api/v1/health` | Public | `200` + `429` | `health.test.js` (`returns 200 ok on /api/v1/health`), `route-authorization-matrix.test.js` |
| 2 | Core | `GET /api/v1/ready` | Public | `200` + `503` | `health.test.js` (`returns 200 ready when database responds`, `returns 503 when database check fails`) |
| 3 | Core / Auth | `POST /api/v1/auth/register` | Public | `202` + `400`/`429`/`503` | `auth.routes.test.js`, `d13-response-contract.test.js` (`register`), `route-authorization-matrix.test.js` |
| 4 | Core / Auth | `POST /api/v1/auth/verify-email` | Public | `200` + `400`/`401`/`429` | `auth.routes.test.js`, `auth.verify-timing.test.js`, `d13-response-contract.test.js` (`verify-email`) |
| 5 | Core / Auth | `POST /api/v1/auth/login` | Public | `200` + `400`/`401`/`403`/`429` | `auth.routes.test.js`, `auth.login-timing.test.js`, `auth.cookie.test.js`, `d13-response-contract.test.js` (`login`) |
| 6 | Core / Auth | `POST /api/v1/auth/refresh` | Cookie (`cinema_refresh`) | `200` + `401`/`403` | `auth.refresh.test.js`, `auth.cookie.test.js`, `d13-response-contract.test.js` (`refresh`) |
| 7 | Core / Auth | `POST /api/v1/auth/logout` | Cookie / Header | `200` + `401`/`403` | `auth.cookie.test.js`, `auth.cors.test.js`, `d13-response-contract.test.js` (`logout`) |
| 8 | Core / Auth | `POST /api/v1/auth/forgot-password` | Public | `202` + `400`/`429`/`503` | `auth.password-reset.test.js`, `d13-response-contract.test.js` (`forgot-password`), `route-authorization-matrix.test.js` |
| 9 | Core / Auth | `POST /api/v1/auth/reset-password` | Public (token) | `200` + `400`/`429` | `auth.password-reset.test.js`, `d13-response-contract.test.js` (`reset-password`), `route-authorization-matrix.test.js` |
| 10 | Core / User | `GET /api/v1/users/me` | Any signed-in role | `200` + `401`/`503` | `user.profile.test.js` (`requires authentication...`, `returns 503`), `user.unit.test.js` (`case 1`) |
| 11 | Core / User | `GET /api/v1/admin/users` | Admin | `200` + `401`/`403`/`503` | `admin-user.routes.test.js` (`lists public user fields...`, `cannot list`), `user.unit.test.js` (`cases 2–4`) |
| 12 | Core / User | `POST /api/v1/admin/users` | Admin | `201` + `400`/`401`/`403`/`409`/`503` | `user.unit.test.js` (`case 5`), `route-authorization-matrix.test.js` |
| 13 | Core / User | `PUT /api/v1/admin/users/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`503` | `admin-user.routes.test.js` (`updates the role and assignments...`), `user.unit.test.js` (`case 7`) |
| 14 | Core / User | `PATCH /api/v1/admin/users/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`503` | `user.unit.test.js` (`cases 6, 8`), `admin-user.routes.test.js` (`forbids an admin from changing their own role...`) |
| 15 | Core / User | `POST /api/v1/admin/users/:id/resend-verification` | Admin | `202` + `400`/`401`/`403`/`404`/`429`/`503` | `auth.resend.test.js` (`enforces admin access, validates IDs, and maps service results`), `route-authorization-matrix.test.js` |
| 16 | Core / Cinema | `GET /api/v1/cinemas` | Public | `200` + `400` | `cinema.test.js` (`lists cinemas with pagination`), `d13-compression.test.js` |
| 17 | Core / Cinema | `GET /api/v1/cinemas/:id` | Public | `200` + `400`/`404` | `cinema.test.js` (`rejects invalid UUID path parameters`, `returns 404 for an unknown cinema`), `route-authorization-matrix.test.js` |
| 18 | Core / Cinema | `GET /api/v1/cinemas/:id/rooms` | Public | `200` + `400`/`404` | `cinema.test.js` (`lists cinemas with pagination`, `rejects invalid UUID`), `route-authorization-matrix.test.js` |
| 19 | Core / Cinema | `GET /api/v1/rooms` | Public | `200` | `cinema.test.js` (`serves the legacy rooms query for the admin frontend`), `route-authorization-matrix.test.js` |
| 20 | Core / Cinema | `GET /api/v1/rooms/:id/seats` | Public | `200` + `400`/`404` | `cinema.test.js` (`rejects invalid UUID path parameters`), `route-authorization-matrix.test.js` |
| 21 | Core / Cinema | `POST /api/v1/cinemas` | Admin | `201` + `400`/`401`/`403` | `cinema.test.js` (`creates a cinema for admin`, `requires an access token`, `forbids non-admin roles`) |
| 22 | Core / Cinema | `PATCH /api/v1/cinemas/:id` | Admin | `200` + `400`/`401`/`403`/`404` | `cinema.test.js` (`rejects empty update bodies`, `returns 404 for an unknown cinema`) |
| 23 | Core / Cinema | `DELETE /api/v1/cinemas/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`409` | `cinema.test.js` (`returns 409 when deleting a cinema with rooms`, `maps referenced-resource conflicts to 409`) |
| 24 | Core / Cinema | `POST /api/v1/cinemas/:id/rooms` | Admin | `201` + `400`/`401`/`403`/`404` | `cinema.test.js` (`requires an access token`, `forbids non-admin roles`), `route-authorization-matrix.test.js` |
| 25 | Core / Cinema | `PATCH /api/v1/rooms/:id` | Admin | `200` + `400`/`401`/`403`/`404` | `cinema.test.js` (`rejects empty update bodies`, `rejects invalid UUID`), `route-authorization-matrix.test.js` |
| 26 | Core / Cinema | `DELETE /api/v1/rooms/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`409` | `cinema.test.js` (`maps referenced-resource conflicts to 409`), `route-authorization-matrix.test.js` |
| 27 | Core / Cinema | `POST /api/v1/rooms/:id/seats` | Admin | `200` + `400`/`401`/`403` | `cinema.test.js` (`accepts both POST and PUT seat replacement for admins`, `returns 400 when replacing seats with duplicate positions`) |
| 28 | Core / Cinema | `PUT /api/v1/rooms/:id/seats` | Admin | `200` + `400`/`401`/`403` | `cinema.test.js` (`accepts both POST and PUT seat replacement for admins`, `forbids non-admin roles`) |
| 29 | Core / Movie | `GET /api/v1/movies` | Public | `200` + `400` | `movie.test.js` (`GET /api/v1/movies returns 200`, `400 VALIDATION_ERROR`), `d13-compression.test.js` |
| 30 | Core / Movie | `GET /api/v1/movies/search` | Public | `200` + `400` | `movie.test.js` (`GET /api/v1/movies/search returns 200`, `returns 400 when q is missing`) |
| 31 | Core / Movie | `GET /api/v1/movies/:id` | Public | `200` + `400`/`404` | `movie.test.js` (`GET /api/v1/movies/:id returns 200`, `400 for invalid UUID`, `404 RESOURCE_NOT_FOUND`) |
| 32 | Core / Movie | `POST /api/v1/movies` | Admin | `201` + `400`/`401`/`403` | `movie.test.js` (`POST /api/v1/movies returns 201`, `400 VALIDATION_ERROR`, `Admin-only protection`) |
| 33 | Core / Movie | `PATCH /api/v1/movies/:id` | Admin | `200` + `400`/`401`/`403`/`404` | `movie.test.js` (`PATCH /api/v1/movies/:id returns 200`, `400 when body is empty`, `404`) |
| 34 | Core / Movie | `DELETE /api/v1/movies/:id` | Admin | `200` + `401`/`403`/`404`/`409` | `movie.test.js` (`DELETE /api/v1/movies/:id returns 200`, `404`, `Admin-only protection`) |
| 35 | Core / Showtime | `GET /api/v1/showtimes` | Public | `200` + `400` | `showtime.test.js` (`GET /api/v1/showtimes returns 200`, `limit > 100` 400, `impossible calendar dates` 400) |
| 36 | Core / Showtime | `GET /api/v1/showtimes/:id` | Public | `200` + `400`/`404` | `showtime.test.js` (`GET /api/v1/showtimes/:id returns 200`, `returns 404 for non-existent showtime`) |
| 37 | Core / Showtime | `POST /api/v1/showtimes` | Admin, Manager (scoped) | `201` + `400`/`401`/`403`/`404`/`409` | `showtime.test.js` (`POST /api/v1/showtimes returns 201`, `409 SHOWTIME_OVERLAP`, `enforces JWT authentication, role check, manager cinema scope`) |
| 38 | Core / Showtime | `PATCH /api/v1/showtimes/:id` | Admin, Manager (scoped) | `200` + `400`/`401`/`403`/`404`/`409` | `showtime.test.js` (`enforces JWT authentication, role check, manager cinema scope`), `route-authorization-matrix.test.js` |
| 39 | Core / Showtime | `PATCH /api/v1/showtimes/:id/status` | Admin, Manager (scoped) | `200` + `400`/`401`/`403`/`404`/`409` | `showtime.test.js` (`PATCH /api/v1/showtimes/:id/status updates status`, `enforces JWT authentication, role check, manager cinema scope`) |
| 40 | Core / Showtime | `GET /api/v1/prices` | Public | `200` + `400` | `showtime.test.js` (`GET /api/v1/prices returns prices list`), `route-authorization-matrix.test.js` |
| 41 | Core / Showtime | `POST /api/v1/prices` | Admin, Manager (scoped) | `201` + `400`/`401`/`403`/`404`/`409` | `showtime.test.js` (`POST /api/v1/prices creates new price tier`, `enforces JWT authentication, role check, manager cinema scope`) |
| 42 | Core / Showtime | `PATCH /api/v1/prices/:id` | Admin, Manager (scoped) | `200` + `400`/`401`/`403`/`404` | `showtime.test.js` (`PATCH /api/v1/prices/:id updates price amount`, `enforces JWT authentication, role check, manager cinema scope`) |
| 43 | Core / Product | `GET /api/v1/products` | Public | `200` | `d13-compression.test.js` (`products`), `route-authorization-matrix.test.js` |
| 44 | Core / Product | `GET /api/v1/admin/products` | Admin | `200` + `401`/`403`/`429`/`503` | `product.admin.test.js` (`lists...`, `401 and 403`, `503`), `d13-response-contract.test.js` (`429`) |
| 45 | Core / Product | `POST /api/v1/admin/products` | Admin | `201` + `400`/`401`/`403`/`413`/`415`/`429`/`503` | `product.admin.test.js` (`creates...`, `400`, `401/403`), `d13-response-contract.test.js` (`413`, `415`, `429`) |
| 46 | Core / Product | `PATCH /api/v1/admin/products/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`413`/`415`/`429` | `product.admin.test.js` (`updates...`, `400`, `404`), `d13-response-contract.test.js` (`413`, `415`, `429`) |
| 47 | Core / Product | `DELETE /api/v1/admin/products/:id` | Admin | `200` + `400`/`401`/`403`/`404`/`409`/`429` | `product.admin.test.js` (`deletes...`, `409 RESOURCE_IN_USE`, `404`), `d13-response-contract.test.js` (`429`) |
| 48 | Core / Booking | `GET /api/v1/showtimes/:id/seats` | Public | `200` + `400`/`404` | `booking.seat-map.test.js`, `booking.seats.test.js`, `route-authorization-matrix.test.js` |
| 49 | Core / Booking | `POST /api/v1/bookings` | Guest or Customer | `201` + `400`/`401`/`403`/`404`/`409` | `booking.creation.test.js`, `booking.unit.test.js` (`enforces RBAC, strict Authorization header`), `d13-response-contract.test.js` |
| 50 | Core / Booking | `DELETE /api/v1/bookings/:id/hold` | Guest (capability) or Customer | `200` + `400`/`401`/`403`/`404`/`409` | `booking.hold.test.js`, `booking.unit.test.js` (`badHoldAuth 401`), `route-authorization-matrix.test.js` |
| 51 | Core / Booking | `POST /api/v1/bookings/:id/cancel` | Guest (OTP) or Customer | `200`/`202` + `400`/`401`/`403`/`404`/`409`/`429`/`503` | `booking.cancellation.routes.test.js` (`requires JWT...`, `maps completed cancellation...`, `requires a complete Guest OTP...`, `maps ownership and terminal refund errors`) |
| 52 | Core / Booking | `GET /api/v1/bookings/me` | Customer | `200` + `400`/`401`/`403` | `booking.history.test.js` (`always scopes Customer history...`, `requires Customer authentication...`), `booking.unit.test.js` |
| 53 | Core / Booking | `GET /api/v1/bookings/:referenceCode` | Customer | `200` + `400`/`401`/`403`/`404` | `booking.history.test.js` (`prevents IDOR on detail...`, `adds the latest cancellation intent to the owner detail only`) |
| 54 | Core / Booking | `GET /api/v1/admin/bookings` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `booking.history.test.js` (`restricts manager lists...`, `allows Admin system-wide data...`, `rejects Staff and Customer`) |
| 55 | Core / Report | `GET /api/v1/reports/revenue` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `report.test.js` (`GET /api/v1/reports/revenue returns 200`, `400 VALIDATION_ERROR`, `403 FORBIDDEN_CINEMA_SCOPE`, `403 FORBIDDEN_ROLE`) |
| 56 | Core / Report | `GET /api/v1/reports/occupancy` | Admin, Manager (scoped) | `200` + `400`/`401`/`403` | `report.test.js` (`GET /api/v1/reports/occupancy returns 200`, `403 FORBIDDEN_CINEMA_SCOPE`, `400 VALIDATION_ERROR`) |
| 57 | Core / Ticket | `POST /api/v1/tickets/lookup/request` | Public | `202` + `400`/`429`/`503` | `ticket.lookup.test.js` (`mounts POST request and verification endpoints`, `bounds unauthenticated lookup traffic`) |
| 58 | Core / Ticket | `POST /api/v1/tickets/lookup/verify` | Public | `200` + `400`/`409`/`429`/`503` | `ticket.lookup.test.js` (`mounts POST request and verification endpoints`, `sets no-store and no-referrer`) |
| 59 | Core / Ticket | `GET /api/v1/tickets/lookup` | Public (deprecated) | `410` | `ticket.lookup.test.js` (`does not allow unverified legacy GET lookup`), `ticket.unit.test.js` (`410 deprecation`) |
| 60 | Core / Ticket | `POST /api/v1/tickets/check-in` | Staff, Manager (scoped) | `200` + `400`/`401`/`403`/`404`/`409` | `ticket.checkin.test.js`, `ticket.checkin-limit.test.js`, `ticket.unit.test.js` (`401/403 RBAC`), `route-authorization-matrix.test.js` |
| 61 | Core / Ticket | `GET /api/v1/showtimes/:id/attendees` | Staff, Manager (scoped) | `200` + `400`/`401`/`403`/`404` | `ticket.checkin.test.js`, `d09-review-v3.test.js`, `ticket.unit.test.js` (`403`), `route-authorization-matrix.test.js` |
| 62 | Core / Ticket | `GET /api/v1/check-in/showtimes` | Staff, Manager (scoped) | `200` + `401`/`403` | `ticket.checkin.test.js`, `ticket.unit.test.js` (`customerForbidden 403`), `route-authorization-matrix.test.js` |
| 63 | Core / Internal | `PATCH /internal/v1/bookings/:id/payment-result` | Internal Payment (API key + HMAC + Ed25519) | `200` + `400`/`401`/`404`/`409` | `payment.confirmation.test.js` (`rejects requests without the internal API key`, `validates callback input`, `rejects an invalid signature`, `parses JSON only after verifying`) |
| 64 | Core / Internal | `POST /internal/v1/bookings/:id/payment-access` | Internal Payment (API key + HMAC + Ed25519) | `200` + `400`/`401`/`404`/`409` | `payment.confirmation.test.js` (`validates signed payment access requests before database access`), `d12-service-token.test.js` |
| 65 | Core / Share (SSR) | `GET /share/movies/:id` | Public | `200` HTML + `400`/`404`/`429`/`500` | `share.test.js` (`GET /share/movies/:id` — `200`, `404`, `500`, `429`), `share.unit.test.js` (`SH7`, `SH8`) |
| 66 | Payment | `GET /api/v1/health` | Public | `200` | `payment.unit.test.js` (`serves /api/v1/health (200), /api/v1/ready (200 / 503)...`) |
| 67 | Payment | `GET /api/v1/ready` | Public | `200` + `503` | `payment.unit.test.js` (`serves /api/v1/health (200), /api/v1/ready (200 / 503)...`) |
| 68 | Payment | `POST /api/v1/payments/process` | Guest (capability) or Customer | `200`/`201` + `400`/`401`/`403`/`409`/`429` | `payment.routes.test.js` (`rejects a payment request without customer or guest credentials`, `rate-limits`, `requires an idempotency key`), `payment.unit.test.js` (`400 INVALID_JSON`) |
| 69 | Payment | `GET /api/v1/payments/:bookingId` | Customer | `200` + `400`/`401`/`403`/`404` | `payment.routes.test.js` (`does not expose payment lookup to guests`), `payment.unit.test.js` (`rejects unauthenticated or non-customer GET /api/v1/payments/:bookingId`) |
| 70 | Payment / Internal | `POST /internal/v1/payments/refund` | Internal Core (API key + Ed25519) | `200` + `400`/`401`/`404`/`503` | `payment.unit.test.js` (`handles POST /internal/v1/payments/refund across 401, 400, 503, 404, and 200`) |
| 71 | Payment / Internal | `POST /internal/v1/payments/booking-history` | Internal Core (API key + HMAC + Ed25519) | `200` + `400`/`401`/`503` | `payment.unit.test.js` (`handles POST /internal/v1/payments/booking-history across 401, 400, 503, and 200`), `d13-response-contract.test.js` |
| 72 | Payment / Internal | `POST /internal/v1/payments/cancellation-reservations` | Internal Core (API key + HMAC + Ed25519) | `200` + `401`/`429` | `payment.routes.test.js` (`limits unauthenticated cancellation attempts across both routes`), `d12-refund-evidence-proxy.test.js`, `openapi.contract.test.js` |
| 73 | Payment / Internal | `POST /internal/v1/payments/cancellation-refunds` | Internal Core (API key + HMAC + Ed25519) | `200` + `401`/`429` | `payment.routes.test.js` (`limits unauthenticated cancellation attempts across both routes`), `d12-refund-evidence-proxy.test.js`, `openapi.contract.test.js` |
| 74 | Notification | `GET /api/v1/health` | Public | `200` | `notification.unit.test.js` (`serves /api/v1/health (200) and /api/v1/ready (200 / 503) with no-store header`) |
| 75 | Notification | `GET /api/v1/ready` | Public | `200` + `503` | `notification.unit.test.js` (`serves /api/v1/health (200) and /api/v1/ready (200 / 503) with no-store header`) |
| 76 | Notification / Internal | `POST /internal/v1/notifications/send-verification` | Internal Core (API key + HMAC + Ed25519) | `202` + `400`/`401`/`415` | `notification.unit.test.js` (`accepts signed verification notification (202) and rejects wrong Ed25519 scope (401)`, `rejects unsupported media type (415)...`) |
| 77 | Notification / Internal | `POST /internal/v1/notifications/send-password-reset` | Internal Core (API key + HMAC + Ed25519) | `202` + `400`/`401` | `notification.unit.test.js` (`accepts signed password-reset notification (202) and rejects wrong scope (401) or invalid token (400)`) |
| 78 | Notification / Internal | `POST /internal/v1/notifications/send-account-exists` | Internal Core (API key + HMAC + Ed25519) | `202` + `400`/`401` | `notification.unit.test.js` (`accepts signed account-exists notification (202) and rejects wrong scope (401) or invalid email (400)`) |
| 79 | Notification / Internal | `POST /internal/v1/notifications/send-ticket` | Internal Core (API key + HMAC + Ed25519) | `202` + `400` | `notification.unit.test.js` (`accepts signed ticket notification (202) with PNG QR attachment and rejects invalid JSON (400)`) |
| 80 | Notification / Internal | `POST /internal/v1/notifications/send-cancellation` | Internal Core (API key + HMAC + Ed25519) | `202` + `409`/`503`/`401` | `notification.unit.test.js` (`accepts signed cancellation notification (202), replays sent (202), and rejects conflict (409) & transport failure (503)`) |

*(Note: Total rows = `80` because `GET /api/v1/health` and `GET /api/v1/ready` appear on Core, Payment, and Notification (`+4` across services) plus `GET /share/movies/{}` SSR non-REST (`+1`), matching `restRuntimeCount: 75` + `nonRest: ["GET /share/movies/{}"]`.)*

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
  - **Role D Migrator Verification (historical verification on `928e881`, `IC_kwDOVqNeBs8AAAAByZFxOg`, migration unchanged since):** Clean/upgrade/rollback/reapply **PASS**; all 5 indexes confirmed with correct ownership, zero duplicate definitions, and preserved data/ACLs.
- **Historical QA-Scale Benchmark via Restricted Payment REST (`928e881`, Run [`49138920231`](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49138920231)):**
  - Conducted by Role D on `928e881`: `150` movies, `300` showtimes, `14,400` `showtime_seats`, `300` bookings over actual restricted Payment REST contract — **6/6 endpoints PASS** (list max p95 `10.86 ms < 200 ms`, seat map p95 `6.28 ms < 100 ms`). Kept strictly as historical SHA `928e881` restricted-REST evidence.
- **CI Loopback Isolated DB Baseline (`056b376` / merge `ad3f6d9`, CI Run [`49272221676`](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49272221676)):**
  - **Raw Report:** [b11-perf-benchmark.json](b11-perf-benchmark.json) (`paymentHistoryMode: 'in-process-isolated-db'` — **isolated DB baseline only**, not inter-service restricted Payment REST).
  - **Seeded Dataset:** `25` movies, `5` cinemas, `9` rooms, `454` seats, `105` showtimes, `5,968` `showtime_seats`, `1` booking (`statement_timeout: 10s`, pool `{ min: 0, max: 5 }`).
  - **Measured Latency & Compression Verification (`allPassed: true`, every warmup & sample HTTP `200` + `data.length >= 1`):**
    - `GET /api/v1/movies?page=1&limit=10`: median **`4.05 ms`**, p95 **`7.73 ms`** (`< 200 ms`, `contentEncoding: gzip`, `movies_status_created_at_idx`)
    - `GET /api/v1/showtimes?status=on_sale&page=1&limit=20`: median **`4.86 ms`**, p95 **`5.67 ms`** (`< 200 ms`, `contentEncoding: gzip`, `showtimes_status_starts_at_idx`)
    - `GET /api/v1/cinemas?page=1&limit=10`: median **`1.92 ms`**, p95 **`3.01 ms`** (`< 200 ms`, `contentEncoding: null`)
    - `GET /api/v1/admin/bookings?page=1&limit=20`: median **`5.95 ms`**, p95 **`8.69 ms`** (`< 200 ms`, `contentEncoding: null`)
    - `GET /api/v1/bookings/me?page=1&limit=10`: median **`4.98 ms`**, p95 **`6.59 ms`** (`< 200 ms`, `contentEncoding: null`)
    - `GET /api/v1/showtimes/:id/seats`: median **`2.69 ms`**, p95 **`3.12 ms`** (`< 100 ms`, `contentEncoding: null`, `showtime_seats_showtime_id_status_hold_expires_at_index`)
  - **D-13 Compression Boundary (`compressionVerification.pass: true`):** Positive (`gzip`, `7,787` bytes raw) on anonymous `/api/v1/movies`; negative (`contentEncoding: null`) on authenticated `/api/v1/movies`, `/api/v1/bookings/me`, and `/api/v1/showtimes/:id/seats`.
  - **Actual Repository Hot-Query `EXPLAIN (ANALYZE, BUFFERS)` + `pg_indexes`:** All 6 repository hot queries (`movies_list`, `showtimes_on_sale`, `bookings_admin_list`, `bookings_by_showtime`, `seat_map_by_showtime`, `tickets_by_booking`) scanned indexed paths (`executionTimeMs < 0.35 ms`) with `pg_indexes` inventory recorded in [b11-perf-benchmark.json](b11-perf-benchmark.json).
  - **DB Guard:** `assertSafeBenchmarkDatabaseUrl` refuses `production`/`staging`, drops `B11_BENCH_ALLOW_NON_TEST_DB`, and restricts non-test DB access to exact `B11_BENCH_ISOLATED_QA_DB` matching `/(qa|bench|sandbox|ci)/i`.

### 5.2. Frontend Initial JS Bundle Budget (`<= 250 KB` gzip)
- **Automated Gate:** [check-bundle-budget.mjs](../../../frontend/scripts/check-bundle-budget.mjs) (`npm run check:bundle`) collects entry `<script type="module">`, `<link rel="modulepreload">`, and recursively traverses static ES `import` dependencies in `dist/assets/*.js`.
- **Measured Result (post-`7a00a8e` sync):** **`137.57 KB` gzip** (`140,871` bytes / `438.28 KB` raw across `6` chunks `<= 250 KB` gzip — **PASS**). Raw report: [bundle-budget.json](bundle-budget.json).
- **Chrome Cold-Cache Network Cross-Check (`vite preview` `/` & live CI Lighthouse `coldScriptCount: 6`):** Confirmed exact `6` first-party JS files fetched on `/` totaling **`140,871` bytes gzip (`137.57 KB`)** — zero extra uncounted dynamic chunks loaded on `/`.

### 5.3. Live-Backend Lighthouse Desktop (`>= 80` Performance)
- **Automated CI Live-Backend Gate (`backend/scripts/b11-live-browser-qa.mjs` in CI `b11-live-browser-qa`, Run [`49272221676`](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49272221676)):**
  - Built production SPA (`VITE_API_BASE_URL=/api/v1 VITE_DEMO_FALLBACK=false`) served over same-origin HTTP with **live PostgreSQL 17 + Core Service + Payment Service** (`25` movies, `5` cinemas, `9` rooms, `454` seats, `105` showtimes).
  - **Raw Report:** [lighthouse-home-desktop.json](lighthouse-home-desktop.json) (Lighthouse `13.8.0`, headless Chrome on `ubuntu-latest`, `056b376` / merge `ad3f6d9`).

| Metric | B-08 Baseline (`d33916d`) | Offline Preview Historical (`2026-12-12`, 502 API) | **Live-Backend CI (`056b376` / `ad3f6d9`, PG 17 + Core + Payment)** | Target | Status |
| --- | :---: | :---: | :---: | --- | :---: |
| **Performance** | `100 / 100` | `92 / 100` | **`100 / 100`** | `>= 80` | **PASS** |
| **Accessibility** | `100 / 100` | `100 / 100` | **`100 / 100`** (`0` violations) | WCAG AA | **PASS** |
| **Best Practices** | `100 / 100` | `77 / 100` *(offline 502s)* | **`100 / 100`** (`apiErrorsCount: 0`, `liveMoviesApi200Count: 1`) | Clean live API | **PASS** |
| **SEO** | `92 / 100` | `91 / 100` | **`92 / 100`** | — | **PASS** |
| **FCP / LCP / CLS** | `0.3s / 0.3s / 0` | `0.6s / 0.6s / 0` | **`0.2s / 0.4s / 0`** | `CLS <= 0.1` | **PASS** |

---

## 6. Live-Backend Browser Responsive, Usability & WCAG AA Verification (§3.4 / §1 / §2.3)

- **Automated Live-Backend Chrome CDP Suite (`b11-live-browser-qa.mjs`, Run `49272221676`):** **`47 / 47` checks PASS (`0` failed)** against live PostgreSQL 17 + Core + Payment + production SPA (`VITE_DEMO_FALLBACK=false`). Raw report: [b11-live-browser-qa.json](b11-live-browser-qa.json); `27` live PNG screenshots stored in [screenshots/](screenshots/).

| Scope & Flows | Viewports Tested | Verified Conditions | Result & Screenshots |
| --- | :---: | --- | --- |
| Public Customer (`/`, `/movies`, `/movies/:id`, `/cinemas`, `/booking/showtimes/:id/seats`, `/login`, `/register`, `/forgot-password`, `/tickets`) | `360×800`, `768×1024`, `1280×900` | `scrollWidth <= innerWidth` (`overflowX: false`), `0` HTTP `>=500`, `0` uncaught JS errors, `0` `NaN`/`Invalid Date`, VND `₫` + `Asia/Ho_Chi_Minh` formatting, `Tab` focus indicator (visible skip link on `seat-map-1280.png`) | **PASS** ([home-360](screenshots/home-360.png), [home-768](screenshots/home-768.png), [home-1280](screenshots/home-1280.png), [movies-360](screenshots/movies-360.png), [movies-1280](screenshots/movies-1280.png), [movie-detail-1280](screenshots/movie-detail-1280.png), [seat-map-360](screenshots/seat-map-360.png), [seat-map-1280](screenshots/seat-map-1280.png)) |
| Empty & Error States (`/movies?q=zzz-no-match-b11`, `/nonexistent-b11-404`) | `1280×900` | Clean empty search state and 404 fallback UI without crash or console errors | **PASS** |
| Authenticated Customer (`/account/bookings` via real UI `/login`) | `360×800`, `1280×900` | Live Core + Payment REST (`POST /internal/v1/payments/booking-history` `200`), confirmed booking `90.000 ₫`, `overflowX: false` | **PASS** ([customer-bookings-360](screenshots/customer-bookings-360.png), [customer-bookings-1280](screenshots/customer-bookings-1280.png)) |
| Admin Dashboard (`/admin/movies`, `/admin/showtimes`, `/admin/prices`, `/admin/combos`, `/admin/bookings`, `/admin/reports`, `/admin/users`) | `768×1024` (tablet), `1280×900` (desktop) | `overflowX: false`, live seeded B-12 catalog/bookings/reports rendered, `₫` & `Asia/Ho_Chi_Minh` formatting, `0` HTTP `>=500` | **PASS** ([admin-movies-768](screenshots/admin-movies-768.png), [admin-movies-1280](screenshots/admin-movies-1280.png), [admin-showtimes-1280](screenshots/admin-showtimes-1280.png), [admin-prices-1280](screenshots/admin-prices-1280.png), [admin-combos-1280](screenshots/admin-combos-1280.png), [admin-bookings-768](screenshots/admin-bookings-768.png), [admin-bookings-1280](screenshots/admin-bookings-1280.png), [admin-reports-1280](screenshots/admin-reports-1280.png), [admin-users-1280](screenshots/admin-users-1280.png)) |
| Staff Check-in (`/admin/checkin` via real UI `/login`) | `768×1024`, `1280×900` | Cinema-scoped check-in showtimes & attendee panel rendered cleanly, `overflowX: false` | **PASS** ([staff-checkin-768](screenshots/staff-checkin-768.png), [staff-checkin-1280](screenshots/staff-checkin-1280.png)) |

- **Direct UI/a11y/CLS fixes applied in B-11 (with RTL regression tests in `usability-a11y.test.jsx`):**
  1. `frontend/src/components/common/ErrorState.jsx`: `text-red-600` -> `text-red-700` on `bg-red-50`.
  2. `frontend/src/features/admin/AdminCombosPage.jsx`: added `loading="lazy"`, `decoding="async"`, `width={40}`, `height={40}` to combo thumbnails.
  3. `frontend/src/features/booking/BookingFlowPage.jsx`: `text-slate-400` -> `text-slate-600` on inactive checkout steps + `aria-hidden="true"` on separators; extracted `booking-flow.reducer.js`.
  4. `frontend/src/layouts/PublicLayout.jsx`: `text-slate-400` -> `text-slate-300` on `bg-slate-900`.
  5. `frontend/src/features/movies/MovieDetailPage.jsx`: preserved B-12 trailer/demo modal while keeping `text-slate-300` on `bg-black` fallback text.
  6. `frontend/src/features/tickets/TicketDetailPage.jsx`: `text-slate-500` -> `text-slate-600` on helper/security notes.
- **Spec Documentation Fix:** Updated `docs/requirements.md` §7.2 (`2` -> `8` unit test cases per module matching §3.2).
