# Core Service

Entry points: `backend/src/server.js` and `app.js`.

**API:** `/api/v1/health`, `/api/v1/ready`, user/catalog/booking/ticket/report REST and `/share/movies/:id` HTML; signed Payment callbacks.

**Data ownership:** Core-owned auth, catalog, booking and ticket data. Cross-service operations are via reviewed REST in restricted mode.

**Run and test:** `npm run start`; `npm test`; `npm run test:integration` on isolated test database. See module READMEs and D12 restricted workflow.

Use the reviewed environment configuration and [deployment guide](../../deployment.md). Validate startup configuration, readiness and correlation; do not substitute the development shared database for restricted evidence. Do not commit credentials. See the [OpenAPI spec](../../openapi.yaml) and [test guide](../../testing.md). Default local Compose runs this service using its own restricted runtime identity. See [D13 acceptance register](../../d13-requirements-traceability.md) for exact-candidate verification; production rollout remains D10.
