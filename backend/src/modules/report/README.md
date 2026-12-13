# report module

Revenue and occupancy reporting, limited by authorized cinema scope.

**Endpoints:** GET `/reports/revenue`, `/reports/occupancy`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Read projections from Core `bookings`, `booking_seats`, `showtimes`, `showtime_seats`, `movies`, `rooms`, `cinemas`. No separate report store.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `report.test.js`; PG `b10.catalog-report-check.mjs`.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
