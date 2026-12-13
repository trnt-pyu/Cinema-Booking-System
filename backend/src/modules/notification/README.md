# notification module

Standalone signed REST receiver/client, templates, SMTP delivery and durable replay receipts.

**Endpoints:** POST `/internal/v1/notifications/send-{verification,ticket,cancellation}` on this baseline; reset/account-exists additions follow #161. Full exact paths/scopes from `notification-contract.js` and OpenAPI. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Notification database: `notification_receipts` (`deploy/notification/init.sql`); no Core/Payment table reads. Mailpit is local/test only.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `npm run test:d11`; D11 actual receiver/Mailpit workflow; restricted D12 tests after sync.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
