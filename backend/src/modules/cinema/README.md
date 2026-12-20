# cinema module

Public cinema/room/seat listing and Admin management.

**Endpoints:** GET `/cinemas`, `/cinemas/:id`, `/cinemas/:cinemaId/rooms`, `/rooms`, `/rooms/:roomId/seats`; admin POST `/cinemas`, PATCH/DELETE `/cinemas/:id`, POST `/cinemas/:cinemaId/rooms`, PATCH/DELETE `/rooms/:id`, PUT/POST `/rooms/:roomId/seats`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `cinemas`, `rooms`, `seats`.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `cinema.test.js`, `cinema.service.test.js`; PG `cinema.db-check.mjs`.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
