# showtime module

Showtime and price listing, scheduling and status transitions, Admin/Manager scope.

**Endpoints:** GET `/showtimes`, `/showtimes/:id`, `/prices`, `/admin/showtimes`; POST `/showtimes`, `/prices`; PATCH `/showtimes/:id`, `/showtimes/:id/status`, `/prices/:id`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

GET `/api/v1/admin/showtimes` requires authentication and admin or manager role; manager scope is cinema-limited. See [router](showtime.routes.js).

**Data boundary:** Core: `showtimes`, `prices`, related room/movie/seat inventory.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `showtime.test.js`; PG `showtime.concurrency-check.mjs`.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
