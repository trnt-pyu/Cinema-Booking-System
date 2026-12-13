# product module

Admin combo/catalog CRUD; public product listing is mounted in Booking.

**Endpoints:** GET/POST `/admin/products`; PATCH/DELETE `/admin/products/:id`; public GET `/products`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `products`; booked items belong to Booking.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `product.admin.test.js`; PG `b10.catalog-report-check.mjs`.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
