# share module

Core SSR HTML share page for crawlers and links; main frontend stays CSR.

**Endpoints:** GET `/share/movies/:id` (HTML, not a JSON REST operation). Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Reads movie presentation data through Core movie service; no separate tables.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `share.test.js`; D08 staging smoke for SSR/CSP/preview restrictions.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
