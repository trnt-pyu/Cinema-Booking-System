# B-11 Evidence & Baseline Inventory (Issue `#159`)

> **Status:** `IN PROGRESS` (Draft PR — baseline inventory & measurement snapshot on `upstream/main` `e363473`; final merge queued after `#133`, `#143` C-10, `#158` A-16, `#161` D-11/D-12, and `#160` D-13 per Issue `#159` merge sequence).
> **Owner:** Role B (`@ntnghia1612`)
> **Related Issues:** `#159` (primary), `#23` (B-09), `#119` (B-10), `#32` (C-09), `#42`/`#99` (D-10), `#47` (S-05), `#123` (S-07), `#158` (A-16), `#160` (D-13).

---

## 1. Baseline Snapshot (`upstream/main` @ `e363473`, 2026-12-12)

### 1.1. Environment
- **Base SHA:** `e363473` (`fix(auth): run scrypt for unknown emails on login (#139) (#162)`)
- **OS / Runtime:** Windows local workstation, Node.js, Vitest `4.1.12` (`@vitest/coverage-v8`), Vite `8.3.8`.
- **PostgreSQL / Docker local:** Not yet executed on `e363473` (`SKIP` — will execute against real PostgreSQL 17 / GitHub Actions `backend-db-integration` in Task 6 & Task 9).

### 1.2. Backend Coverage Baseline (`npm run test:coverage` on `e363473`)
- **Command:** `cd backend && npm run test:coverage` (`vitest run --coverage --coverage.provider=v8 --coverage.include="src/**/*.js" --coverage.exclude="src/server.js"`)
- **Test Result:** `47 / 47` Vitest files passed, `478 / 478` tests passed (`PASS`).
- **Overall `All files` (`backend/src/**/*.js` excl. `src/server.js`):**

| Metric | Baseline (`e363473`) | Spec §3.2 Target | Status |
| --- | ---: | ---: | :---: |
| Statements | `54.82%` | `>= 60%` (proposed CI gate) | **GAP (-5.18%)** |
| Branches | `48.48%` | `>= 60%` (stretch / report honestly) | **GAP (-11.52%)** |
| Functions | `57.55%` | `>= 60%` (stretch / report honestly) | **GAP (-2.45%)** |
| Lines | `57.87%` | `>= 60%` (proposed CI gate) | **GAP (-2.13%)** |

### 1.3. Backend Module Inventory (`backend/src/modules/` — 12 Modules)

| Module | Current Vitest Files | Baseline Stmts / Lines | `>= 8` Pure Vitest Unit Cases? | Planned B-11 Action |
| --- | --- | ---: | :---: | --- |
| `auth` | 9 files (`auth.*.test.js`) | `85.52% / 90.20%` | Yes (verify pure vs HTTP split) | Audit & record exact case IDs |
| `user` | `user.profile.test.js` (2), `admin-user.routes.test.js` (14) | `72.81% / 80.76%` (`41.23%` Branch) | Needs pure unit + branch expansion | Add `user.unit.test.js` (`>=10` cases) |
| `cinema` | `cinema.service.test.js` (17), `cinema.test.js` (14) | `71.53% / 73.75%` | Yes | Audit & record exact case IDs |
| `movie` | `movie.test.js` (42) | `84.33% / 85.07%` | Yes | Audit & record exact case IDs |
| `showtime` | `showtime.test.js` (27) | `66.92% / 67.82%` | Yes | Add bounded pagination unit/API tests |
| `report` | `report.test.js` (20) | `83.83% / 86.45%` | Yes | Audit & record exact case IDs |
| `product` | `product.admin.test.js` (3 schema unit + 9 HTTP) | `80.68% / 81.06%` | **NO (only 3 pure unit)** | Add `product.unit.test.js` (`>=10` cases) |
| `booking` | `booking.*.test.js` (30 total) | `39.75% / 40.71%` (`payment-confirmation.service.js` `0.98%`) | Needs service unit expansion | Add `booking.unit.test.js` (`>=20` cases) |
| `payment` | `payment.*.test.js` (31 total) | `45.37% / 46.43%` (`payment.service.js` `12.50%`) | Needs service unit expansion | Add `payment.unit.test.js` (`>=20` cases) |
| `ticket` | `ticket.*.test.js` (31 total) | `28.31% / 30.40%` (`ticket.service.js` `0.90%`) | Needs service unit expansion | Add `ticket.unit.test.js` (`>=20` cases) |
| `notification` | `email.sender.test.js` (4) + 3 native `node:test` files | `11.01% / 12.44%` (`notification-app.js` `0%`) | **NO (only 4 Vitest)** | Add `notification.unit.test.js` (`>=20` cases), keep `*.native.mjs` |
| `share` | `share.test.js` (26) | `96.66% / 98.11%` | Yes | Audit & record exact case IDs |

### 1.4. Frontend Initial JS Bundle Baseline (`npm run build` on `e363473`)
- **Command:** `cd frontend && npm run build`
- **Initial route (`/`) JS chunks referenced in `frontend/dist/index.html`:**
  - `index-Cdx6Iq-m.js`: `350.01 kB` (`108.79 kB` gzip)
  - `hooks-CfN0NJNf.js`: `74.32 kB` (`24.49 kB` gzip)
  - `movie.api-*.js`: `11.62 kB` (`4.03 kB` gzip)
  - `jsx-runtime-*.js`: `8.24 kB` (`3.11 kB` gzip)
  - `rolldown-runtime-*.js`: `0.72 kB` (`0.42 kB` gzip)
  - `QueryClientProvider-*.js`: `0.42 kB` (`0.29 kB` gzip)
- **Total Initial JS (`/`):** **`141.13 kB` gzip** (Target: `<= 250 KB` gzip — **BASELINE PASS**, will re-verify on final synced SHA via automated `check:bundle` script).

### 1.5. Database Index & Pagination Audit Baseline (`e363473`)
- **Missing composite indexes identified for forward-only migration (Role D migrator review):**
  - `movies (status, created_at)`
  - `showtimes (movie_id, status, starts_at)`
  - `showtimes (status, starts_at)`
  - `bookings (showtime_id, status)`
  - `tickets (booking_id)`
- **Pagination gap identified:** `GET /api/v1/showtimes` (`ShowtimeRepository.findMany`) currently returns unbounded rows without `page`/`limit` (`<= 100`).
- **Spec doc discrepancy identified:** `docs/requirements.md` §7.2 line 163 states `tối thiểu 2 trường hợp kiểm thử cho mỗi module` instead of `>= 8` per original lecturer spec §3.2.

---

## 2. Acceptance Gate Tracking (Issue `#159`)

- [ ] **Gate 1 (Testing & Coverage §3.1/§3.2):** Full system inventory (`module -> test -> case IDs -> count`), `>= 8` meaningful Vitest unit cases/module, `>= 1` success + `>= 1` error Supertest per primary endpoint, `>= 2` RTL components + full FE flow coverage, `services/api` coverage `>= 60%` with reproducible report & CI gate, §3.1 security matrix verified on candidate SHA.
- [ ] **Gate 2 (Performance & Usability §3.3/§3.4):** Actual PG API timing (`< 200 ms` list, `< 100 ms` seat), `EXPLAIN (ANALYZE, BUFFERS)` + composite indexes + pagination + no N+1 + pool/timeout/compression verified, initial JS bundle `<= 250 KB` gzip, Lighthouse Desktop `>= 80`, responsive `360`/`768`/`1280` + WCAG AA + keyboard + Intl (`VND`/`Asia/Ho_Chi_Minh`) fixes & screenshots.
- [ ] **Gate 3 (Single PR & Exact-HEAD Evidence):** Synced after `#133`/`#143`/`#158`/`#161`/`#160`/`#164`, exact-HEAD CI & reports, `docs/requirements.md` §7.2 fix, `docs/testing.md` Role B/B-11 section, B-09 `#23` & B-10 `#119` cross-verification, valid review approvals.
