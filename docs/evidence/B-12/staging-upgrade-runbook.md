# B-12 Controlled Staging / Existing-DB Upgrade Runbook (Role D Handoff)

> **Ownership boundary:** Role B (`@ntnghia1612`) delivers and tests the dataset and controlled upgrade/refresh tooling; **Role D (`@trnt-pyu`)** reviews `catalog-seeds.cjs` allowlist, migrator permissions, backup/rollback gates, and executes any staging/cloud operation. **Never enable `STAGING_SEED_DEMO=true` permanently or open public DB access.**

## 1. Preconditions

1. Deploy the B-12 build image first so `frontend/dist/posters/b12-movie-01.svg`..`24.svg` are present in `./staging/public/posters/`.
2. Take a full PostgreSQL logical/snapshot backup (`pg_dump` or managed provider point-in-time snapshot) **before** running `--apply`.
3. Run from a one-off maintenance shell using the **migrator/maintenance DB identity** (both `b12-upgrade-catalog.mjs` and `b12-refresh-schedule.mjs` verify actual PostgreSQL `current_database()`, `current_user`, `session_user`, and required table privileges, refusing restricted `d12_*_runtime` roles).
4. Verify migrations are up to date (`node staging/db-maintenance.mjs verify`).

## 2. Step 1 — Dry-Run Inventory (Read-Only, Zero DB Writes)

```bash
cd /app/backend
B12_ALLOW_CONTROLLED_UPGRADE=1 node scripts/b12-upgrade-catalog.mjs --dry-run
```

Inspect the emitted JSON report (contains zero PII/secrets):
- `planned`: projected inserts for new movies (`19`), cinemas (`4`), rooms (`8`), seats (`448`), combos (`6`), showtimes (`104`), prices (`312`), `showtimeSeats` (`5968`).
- `inserted`: `0` on `--dry-run`; exact PostgreSQL `RETURNING`-measured row counts on `--apply --confirm`.
- `skipped`: skipped counts & `emptyExistingRooms` (pre-existing B-12 rooms kept untouched even when empty).
- `updatedLegacyMovies`: legacy IDs (`11111111-...`..`55555555-...`) whose `poster_url` / `trailer_url` still match exact v1 Unsplash / `demo_*` fingerprints.
- `skippedAdminModified`: any legacy field previously customized by an Admin (guaranteed **not** overwritten).
- `skippedAlreadyCurrent`: legacy rows already upgraded to v2.

## 3. Step 2 — Transactional Apply (Explicit `--apply --confirm`)

```bash
cd /app/backend
B12_ALLOW_CONTROLLED_UPGRADE=1 node scripts/b12-upgrade-catalog.mjs --apply --confirm
```

Behavior:
- Runs inside a single PostgreSQL transaction (full rollback on any error).
- Never deletes, truncates, or modifies `bookings`, `booking_seats`, `booking_items`, `payments`, `tickets`, `users`, or Admin-edited catalog fields.
- Keeps `00_demo_catalog.cjs` legacy IDs (`aaaaaaaa-...`, `bbbbbbbb-...`, `cccccccc-...`, `dddddddd-...`, `eeeeeeee-...`, `ffffffff-...`) untouched.

## 4. Step 3 — Controlled Future Schedule Refresh (Periodic Demo Prep)

Whenever the demo window ages and new future `on_sale` showtimes are needed without shifting existing bookings (rejects `--from` before today `Asia/Ho_Chi_Minh`, filters out any slot `<= now`, acquires `rooms` `FOR UPDATE` locks, validates active `movies`/`rooms`/`seats` in DB, and requires `--apply --confirm` + `B12_ALLOW_CONTROLLED_UPGRADE=1` / `B12_ALLOW_SCHEDULE_REFRESH=1` in `NODE_ENV=production`):

```bash
# Preview non-overlapping future occurrences
cd /app/backend
B12_ALLOW_CONTROLLED_UPGRADE=1 node scripts/b12-refresh-schedule.mjs --from=2026-12-24 --days=14 --dry-run

# Apply non-overlapping future occurrences + prices + showtime_seats
B12_ALLOW_CONTROLLED_UPGRADE=1 node scripts/b12-refresh-schedule.mjs --from=2026-12-24 --days=14 --apply --confirm
```

## 5. Step 4 — Post-Upgrade Verification & Rollback

1. Re-run `--dry-run` and confirm `planned` and `inserted` counts are all `0` and `updatedLegacyMovies` is `[]`.
2. Run D-08 public smoke & SSR acceptance against the staging URL (`node deploy/staging/smoke.mjs <origin>` and `node deploy/staging/ssr-acceptance.mjs <origin>`), confirming `/api/v1/movies`, `/api/v1/showtimes` (future `on_sale` > 0), `/api/v1/showtimes/:id/seats` (`standard`/`vip`/`couple`), and `/posters/b12-movie-01.svg` return HTTP `200`.
3. Keep `STAGING_SEED_DEMO=false`.
4. **Rollback:** If any anomaly occurs, restore the pre-upgrade PostgreSQL backup snapshot taken in Section 1.
