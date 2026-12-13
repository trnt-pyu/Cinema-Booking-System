# Notification Service

Entry points: `backend/src/notification-server.js` and `notification-app.js`.

**API:** `/api/v1/health`, `/api/v1/ready`, signed POST operations from `notification-contract.js`.

**Data ownership:** Separate Notification receipt database, SMTP transport. No cross-service SQL, no plaintext secret delivery queue.

**Run and test:** D11 Notification integration workflow and D12 restricted Compose; `npm run test:d11`; see [independent runbook](../../d11-d12-independent-acceptance.md).

Use the reviewed environment configuration and [deployment guide](../../deployment.md). Validate startup configuration, readiness and correlation; do not substitute the development shared database for restricted evidence. Do not commit credentials. See the [OpenAPI spec](../../openapi.yaml) and [test guide](../../testing.md). Final integrated root bootstrap remains a #160 acceptance gate after #161.
