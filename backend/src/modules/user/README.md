# user module

User profile, Admin user management and Staff/Manager assignments.

**Endpoints:** GET/PATCH `/users/me`; GET/POST `/admin/users`; PUT/PATCH `/admin/users/:id`. POST `/admin/users/:id/resend-verification`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

PATCH `/api/v1/users/me` requires authentication; its strict JSON DTO accepts `fullName` and/or `phone` (nullable), with validation in [shared schema](../../../../shared/validation/user.js). See [router](user.routes.js) and [OpenAPI](../../../../docs/openapi.yaml).

**Data boundary:** Core: `users`, `staff_assignments`, `refresh_sessions`.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `user.profile.test.js`, `admin-user.routes.test.js`; PG `a07.rbac-check.mjs`, `a07.scope-check.mjs`.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
