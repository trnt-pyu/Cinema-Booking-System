# notification module

Standalone signed REST receiver/client, templates, SMTP delivery and durable replay receipts.

**Endpoints:** POST `/internal/v1/notifications/send-{verification,password-reset,account-exists,ticket,cancellation}`. Full exact paths/scopes from `notification-contract.js` and OpenAPI. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Notification database: `notification_receipts` (`deploy/notification/init.sql`); no Core/Payment table reads. Mailpit is local/test only.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `npm run test:d11`; D11 actual receiver/Mailpit workflow; restricted D12 tests.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
