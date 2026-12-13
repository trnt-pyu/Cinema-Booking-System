# auth module

Registration, verification, password reset, login and refresh/logout.

**Endpoints:** POST `/auth/{register,verify-email,login,forgot-password,reset-password,refresh,logout}`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `users`, `email_verification_tokens`, `password_reset_tokens`, `refresh_sessions`.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `auth.*.test.js`; PostgreSQL `auth.*-check.mjs`; D13 response-contract test. Verify Origin, JWT, rotation, OTP and no credential DTO leakage.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
