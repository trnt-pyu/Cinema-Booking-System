# auth module

Registration, verification, password reset, login and refresh/logout.

**Endpoints:** POST `/auth/{register,verify-email,login,forgot-password,reset-password,refresh,logout}`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core: `users`, `email_verification_tokens`, `password_reset_tokens`, `refresh_sessions`.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `auth.*.test.js`; PostgreSQL `auth.*-check.mjs`; D13 response-contract test. Verify Origin, JWT, rotation, OTP and no credential DTO leakage.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
