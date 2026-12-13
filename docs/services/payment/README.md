# Payment Service

Entry points: `backend/src/payment-server.js` and `payment-app.js`.

**API:** `/api/v1/health`, `/api/v1/ready`, `/api/v1/payments/process`, `/api/v1/payments/:bookingId` and signed internal history/refund/cancellation.

**Data ownership:** Payment owns payment/refund/reconciliation data. Restricted C10/C08 final boundaries are inherited from #161.

**Run and test:** `npm run start:payment`; payment unit/PG and D12 restricted suites; no actual payment gateway.

Use the reviewed environment configuration and [deployment guide](../../deployment.md). Validate startup configuration, readiness and correlation; do not substitute the development shared database for restricted evidence. Do not commit credentials. See the [OpenAPI spec](../../openapi.yaml) and [test guide](../../testing.md). Default local Compose runs this service using its own restricted runtime identity. See [D13 acceptance register](../../d13-requirements-traceability.md) for exact-candidate verification; production rollout remains D10.
