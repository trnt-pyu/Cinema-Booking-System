# ticket module

Ticket issuance, QR/manual credential handling, verified Guest lookup and Staff/Manager check-in.

**Endpoints:** POST `/tickets/lookup/request`, `/tickets/lookup/verify`, `/tickets/check-in`; GET `/tickets/lookup` (410), `/showtimes/:id/attendees`, `/check-in/showtimes`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `tickets`, `ticket_checkins`, `ticket_lookup_challenges`, `ticket_lookup_rate_limits`; authorized booking/showtime data.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `ticket.*.test.js`; PG `ticket.db-check.mjs`, `ticket.issuance-check.mjs`, `ticket.lookup-check.mjs`, `ticket.checkin-check.mjs`.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
