# B-12 Final Demo Dataset & Catalog Seeding — Acceptance Evidence (`#168`)

- **Dataset Version:** `2026.12-b12.1`
- **Base Baseline:** `upstream/main` (`e5ac15e`, synced after `#172` & `#174`, plus merged `A-16 #167`, `D-11/D-12 #161`, `D-13 #169`, `B-10 #164`)
- **PR Branch:** `feat/B-12-demo-dataset-seeding` (Linked: `Relates to #168`)
- **Verification Reference Date (`Asia/Ho_Chi_Minh`):** `2026-12-14` (`on_sale` window `2026-12-15`..`2026-12-24`, `draft` `2026-12-25`, historical `completed` `2026-12-12`..`2026-12-13`)
- **Tested Implementation:** Exact PR `HEAD` after Role C & Role D review-fix follow-up (see exact-HEAD GitHub Actions CI run links on PR `#173`; prior baseline `8562c35` recorded `1,191` local vs `1,199` CI due to `#172` sync before `a6479e4`, now converged at `1,201` local after adding `#172` + 2 new Role D unit tests).
- **Local Verification Environment:** Windows x64, Node.js `v26.13.1`, **PostgreSQL 17.12** (`cinema_test`, isolated scratch schemas + fresh `public` reset), Google Chrome headless CDP (`360px` / `768px` / `1280px`).
- **Docker Compose / D-08 Staging Container Note:** Local Windows dev workstation does not have Docker Desktop installed (`docker` CLI absent); full `default-compose` (D-13 restricted 3-service Compose + rerun/restart persistence) and `staging-smoke` (D-08 `db-qa.mjs` SHA-256 snapshot invariance + `smoke.mjs` + `ssr-acceptance.mjs`) are verified on **GitHub Actions `ubuntu-24.04` CI** on the exact PR HEAD (not claimed locally).

---

## 1. Seeded Dataset Inventory & Entity Counts (Measured on PostgreSQL 17.12)

Command: `seedCatalog(db)` (`backend/db/catalog-seeds.cjs` -> `00_demo_catalog.cjs`, `01_movie_catalog.cjs`, `02_b12_demo_dataset.cjs`) after `db.migrate.latest()` on clean PostgreSQL 17.12:

| Entity / Table | Legacy (`00_demo_catalog.cjs`) | B-12 Quality Dataset (`01` + `02`) | Total in DB | Target (#168 Internal) | Status |
| --- | ---: | ---: | ---: | --- | :--: |
| `movies` | 1 (`Phim demo`, excluded from quality target) | **24** (`14` `now_showing`, `7` `coming_soon`, `3` `ended`) | **25** | 24 (`>=12` now_showing, `>=6` coming_soon) | **PASS** |
| `cinemas` | 1 (`Rạp mẫu A`) | **4** (`CineNova Sài Gòn Center`, `Thủ Đức Plaza`, `Hoàn Kiếm`, `Sông Hàn`) | **5** | 4 fictional clusters | **PASS** |
| `rooms` | 1 (`Phòng 1`) | **8** (2/cinema: 4×48 seats + 4×64 seats) | **9** | 8 rooms (`>=2`/cinema) | **PASS** |
| `seats` | 6 (`4` std, `2` vip) | **448** (`224` std, `160` vip, `64` couple = `32` bidirectional pairs) | **454** | 320–640 seats, `>=2` couple pairs/room | **PASS** |
| `showtimes` | 1 (`draft` 2027-01-01) | **104** (`96` future `on_sale` across 10 days VN, `4` `draft`, `4` `completed`) | **105** | 80–120 showtimes, `>=7` days | **PASS** |
| `prices` | 0 | **312** (`104 × 3`: `standard < vip < couple` integer VND) | **312** | All 3 seat types/showtime | **PASS** |
| `showtime_seats` | 0 | **5,968** (`100%` of room seats initialized `available`) | **5,968** | Full seat inventory | **PASS** |
| `products` (active combos) | 2 | **6** | **8** | 6–8 active combos | **PASS** |
| `users` (public catalog seed) | 0 | **0** (strictly separated; opt-in provisioning only) | **0** | Zero creds in public seed | **PASS** |

- **Genre coverage:** `14` distinct Vietnamese genre tags across `ALL_B12_QUALITY_MOVIES` (`Hành động`, `Tâm lý`, `Khoa học viễn tưởng`, `Hoạt hình`, `Gia đình`, `Hài hước`, `Kinh dị`, `Phiêu lưu`, `Chính kịch`, `Tình cảm`, `Âm nhạc`, `Giật gân`, `Bí ẩn`, `Thể thao`).
- **Format coverage:** `2D`, `3D`, `IMAX` (all IMAX showtimes strictly placed in IMAX-capable rooms `SG-R2` and `HN-R2`).
- **Schedule integrity:** `0` room overlaps respecting `duration_minutes + 15` min cleaning buffer; all `14` `now_showing` movies have `>= 2` future `on_sale` showtimes; all `4` CineNova cinemas & `8` rooms have future `on_sale` showtimes; `coming_soon`/`ended` movies have `0` public `on_sale` showtimes.

---

## 2. Automated Verification Matrix

| Check | Command | Actual Result | Status |
| --- | --- | --- | :--: |
| B-12 dataset invariants & schema parity | `cd backend && npx vitest run tests/b12.dataset.unit.test.js` | `6 / 6` PASS | **PASS** |
| B-12 upgrade, schedule refresh, A-16 provisioning & tx guards | `cd backend && npx vitest run tests/b12.tooling.unit.test.js` | `23 / 23` PASS (PG DB identity verification, `--confirm` + production guard, `FOR UPDATE` + CAS concurrency, `staff_assignments` cinema-scope/identity guards, cancelled showtime ID handling & unified schedule candidate validation, B-11 `page`/`limit` pagination, fail-closed customer retry / corrupted checkpoint guards, secret-safe error sanitization, exact report reconciliation & real `bcrypt-hmac-sha384$v1$` verify) | **PASS** |
| D-13 catalog-seeds frozen allowlist & bootstrap guard | `cd backend && npx vitest run tests/d13-bootstrap.test.js` | `15 / 15` PASS | **PASS** |
| Backend full Vitest + native D-11 suite (Local vs CI) | Local: `cd backend && npx vitest run --maxWorkers=2 --testTimeout=25000 && npm run test:d11` (`--maxWorkers=2 --testTimeout=25000` for Windows cold `spawnSync` in `auth.config-production.test.js`); CI: `npm run test:ci` on `ubuntu-24.04` | Local: `1,201 / 1,201` Vitest (`74` files, incl. `#172` + B-12 regressions) + `26 / 26` `test:d11` PASS; CI count reported per exact-HEAD `Backend lint and unit tests` run | **PASS** |
| Backend lint & OpenAPI parity | `cd backend && npm run lint && npm run openapi:check && npm run openapi:inventory` | `0` lint errors; `75 / 75` routes (`missing: []`, `stale: []`) | **PASS** |
| **B-12 integration với Mailpit API stand-in (`PG 17.12` + real Core + Payment Simulator)** | `TEST_DATABASE_URL=.../cinema_test node --test tests/integration/b12.seed-acceptance-check.mjs` | `4 / 4` suites PASS (`76.5 s`) on PG `17.12` (apply `RETURNING` deltas & second-run `0`, past referenceDate/`starts_at < now < ends_at` completed guard/mutated movie/empty room, cancelled occurrence refresh, Admin-emptied room non-restoration, customer fail-closed retry without checkpoint, fallback seat + double mid-run interruption recovery, `3/3` in-process Mailpit stand-in check-ins + `409 TICKET_ALREADY_CHECKED_IN` persisted `'used'` verification, exact `totalAmountVnd` sum & zero duplicate payments) | **PASS** *(Mailpit stand-in)* |
| **Standalone B-12 transaction runner (non-Mailpit local)** | `b12-provision-demo-accounts.mjs` + `b12-seed-demo-transactions.mjs` against standalone Core + Payment Simulator (without Mailpit) | `13 / 13` bookings/payments created (`9` confirmed, `2` cancelled/refunded, `1` failed customer + `1` failed guest w/ `0` tickets & seat release); **`3` check-in steps `SKIP` (no external Mailpit)**; Admin (`2,721,000 ₫`, `12` tickets), Manager SG (`1,301,000 ₫`, `5` tickets), Manager HN (`877,000 ₫`, `4` tickets) reconciliation & `403` RBAC PASS; same-`runTag` rerun (`13/13` reused, `0` duplicate rows, `0` delta) PASS | **PARTIAL** *(3 check-ins SKIP without Mailpit)* |
| **Actual B-12 transaction runner (`b12-seed-demo-transactions.mjs`) với Mailpit thật trong Compose** | `B12_DEMO_TRANSACTIONS_ENABLE=1 MAILPIT_BASE_URL=http://127.0.0.1:8025 npm run db:seed:demo-transactions` trong Docker Compose | Chưa chạy trực tiếp chính B-12 runner kèm Mailpit thật trong Compose (Windows dev thiếu Docker Desktop; CI `default-compose` chỉ xác minh 3-service stack + OTP/ticket delivery runtime chung) | **NOT VERIFIED** |
| Frontend B-12 posters, demo showcase vs official trailer labels, XSS & Admin modal tests | `cd frontend && npx vitest run --maxWorkers=2 src/features/movies/b12-trailer-poster.test.jsx src/features/movies/movie.xss.test.jsx src/features/movies/movies.test.jsx src/features/admin/admin.test.jsx` | `66 / 66` PASS (`36 / 36` movies + `30 / 30` admin), `eslint .` `0` errors, `vite build` PASS (`24` SVGs in `dist/posters/`, zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warning) | **PASS** |
| D-12 secret/credential pattern scan across all B-12 files | `scripts/d12-compliance-audit.py` `PATTERNS` scan | `0` findings across all changed/added files | **PASS** |
| Full Docker Compose D-13 & D-08 Staging container QA (stack platform) | GitHub Actions CI (`d13-technical.yml` `default-compose` & `staging.yml` `staging-smoke`) | Executed on exact PR HEAD in GitHub Actions `ubuntu-24.04` (verifies restricted Compose stack + D-08 staging persistence, not the standalone B-12 transaction runner) | **CI-VERIFIED** *(stack platform checks)* |

---

## 3. Redacted Live API & Report Verification Summary

Executed on live Core + Payment Simulator + PostgreSQL 17.12 (`VITE_DEMO_FALLBACK=false`, real HTTP requests, zero credentials printed):

- `GET /api/v1/movies?page=1&limit=5` -> HTTP `200`, `pagination: { page: 1, limit: 5, total: 25, totalPages: 5 }`, `posterUrl: "/posters/b12-movie-01.svg"`..`"/posters/b12-movie-24.svg"`.
- `GET /api/v1/cinemas?page=1&limit=10` -> HTTP `200`, `5` cinemas (`CineNova Hoàn Kiếm`, `CineNova Sài Gòn Center`, `CineNova Sông Hàn`, `CineNova Thủ Đức Plaza`, `Rạp mẫu A`).
- `GET /api/v1/showtimes?status=on_sale` -> HTTP `200`, `96` future `on_sale` showtimes (`draft` and `completed` excluded).
- `GET /api/v1/showtimes/:id/seats` -> HTTP `200`, `64` seats (`32` standard, `24` vip, `8` couple = 4 bidirectional pairs), positive integer VND prices.
- `GET /api/v1/products` -> HTTP `200`, `8` active combos.
- `GET /api/v1/reports/revenue` & `GET /api/v1/reports/occupancy` (after 13 real-API transactions across 3 cinemas & 10 movies):
  - **Admin:** `totalRevenueVnd: 2721000`, `ticketsSold: 12`, `confirmedBookings: 9`, `bookedSeats: 12 / 5968` (`0.2%`).
  - **Manager SG (`SG` + `TD` scope):** `totalRevenueVnd: 1301000`, `ticketsSold: 5`, `confirmedBookings: 4`, `bookedSeats: 5 / 2976` (`0.17%`).
  - **Manager HN (`HN` scope):** `totalRevenueVnd: 877000`, `ticketsSold: 4`, `confirmedBookings: 3`, `bookedSeats: 4 / 1760` (`0.23%`).
  - **Cross-cinema & role RBAC isolation:** `manager.sg` -> `PATCH /api/v1/prices/:hnPriceId` (`403 FORBIDDEN_CINEMA_SCOPE`), `GET /api/v1/reports/revenue|occupancy?cinemaId=<HN>` (`403 FORBIDDEN_CINEMA_SCOPE`), `manager.hn` -> `GET /api/v1/reports/revenue?cinemaId=<SG>` (`403 FORBIDDEN_CINEMA_SCOPE`), `customer` -> `/api/v1/reports/revenue|occupancy` (`403`), `staff.hn`/`staff.sg` -> foreign-cinema `GET /api/v1/showtimes/:id/attendees` (`403 FORBIDDEN_CINEMA_SCOPE`).
  - **Note for live `/admin/reports` demo:** seeded future `on_sale` showtimes begin on `today + 1` (Vietnam time) for 24-hour CI determinism; set `Đến ngày` to `today + 10` on `/admin/reports` (as shown in `admin-reports-1280.png`) to include future showtime occupancy alongside revenue.

---

## 4. Live UI Responsive Screenshots (`360px` / `768px` / `1280px`, Real API + PG 17.12)

All screenshots captured via headless Chrome CDP against the live SPA (`VITE_DEMO_FALLBACK=false`) with `scrollWidth <= innerWidth` (`overflowX: false`) and zero exposed secrets/PII:

| Screen | Viewport | Horizontal Overflow | Evidence |
| --- | :-: | :-: | --- |
| Public Movie Catalog (`/movies`) | `1280×900` | `false` | [`home-movies-1280.png`](screenshots/home-movies-1280.png) |
| Public Movie Catalog (`/movies`) | `768×1024` | `false` | [`home-movies-768.png`](screenshots/home-movies-768.png) |
| Public Movie Catalog (`/movies`) | `360×800` | `false` | [`home-movies-360.png`](screenshots/home-movies-360.png) |
| Movie Detail & Live Showtimes (`/movies/:id`) | `1280×900` | `false` | [`movie-detail-1280.png`](screenshots/movie-detail-1280.png) |
| Interactive Seat Map w/ Standard, VIP & Couple (`/booking/showtimes/:id/seats`) | `1280×900` | `false` | [`seat-map-1280.png`](screenshots/seat-map-1280.png) |
| Admin Movie Catalog (`/admin/movies`) | `1280×900` | `false` | [`admin-movies-1280.png`](screenshots/admin-movies-1280.png) |
| Admin Revenue & Occupancy Reports (`/admin/reports`, live `2.721.000 ₫`, `12/5712 ghế`) | `1280×900` | `false` | [`admin-reports-1280.png`](screenshots/admin-reports-1280.png) |

---

## 5. Cross-Role Review & Handoff Checklist

- **Role A (`@thandan1241`):** Review `backend/scripts/b12-provision-demo-accounts.mjs` (reuses `createPasswordHasher` from `backend/src/modules/auth/password.js`, A-16 `bcrypt-hmac-sha384$v1$` + `scrypt` compatible, zero hardcoded hashes/peppers, two-cinema `staff_assignments`) and fictional cinema/room/seat layout contract.
- **Role C (`@ciroz217`):** Review bidirectional `couple_pair_id` seeding, `showtime_seats` + `prices` invariants, and real-API synthetic transaction flow in `b12-seed-demo-transactions.mjs` (confirmed, cancelled/refunded, failed payment zero-ticket check).
- **Role D (`@trnt-pyu`):** Review `backend/db/catalog-seeds.cjs` allowlist registration, `backend/tests/d13-bootstrap.test.js`, D-12/D-13 ownership boundaries (zero Payment/Notification SQL writes, zero widened grants), and [`staging-upgrade-runbook.md`](staging-upgrade-runbook.md) for controlled staging/cloud execution.
- **D-10 (`#42`/`#99`) & S-06 (`#48`) Handoff:** Cloud seeding, final 5-flow Playwright E2E (note: Admin setup E2E still performs Admin UI operations rather than relying solely on seed), and final demo report/video remain owned by D-10/S-06; B-12 closes upon local/Compose/CI seed acceptance and cross-role review.
- **Additional Docs:** [`media-provenance.md`](media-provenance.md), [`staging-upgrade-runbook.md`](staging-upgrade-runbook.md).
