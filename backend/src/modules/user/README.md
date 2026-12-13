# user module

User profile, Admin user management and Staff/Manager assignments.

**Endpoints:** GET `/users/me`; GET/POST `/admin/users`; PUT/PATCH `/admin/users/:id`. Final Admin resend addition is verified after #161 sync. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `users`, `staff_assignments`, `refresh_sessions`.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `user.profile.test.js`, `admin-user.routes.test.js`; PG `a07.rbac-check.mjs`, `a07.scope-check.mjs`.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
