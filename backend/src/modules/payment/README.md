# payment module

Payment Service simulation, idempotency/reconciliation and signed cancellation protocol; Core callback uses reviewed contract.

**Endpoints:** POST `/payments/process`, GET `/payments/:bookingId`; internal POST `/payments/refund`, `/payments/cancellation-reservations`, `/payments/cancellation-refunds`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Payment-owned `payments`, `payment_refunds`, `payment_confirmation_outbox`, signed receipt/reservation state. Final ownership and history path follow #161; never query Core tables with restricted Payment credentials.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `payment.*.test.js`, `refund-client.test.js`; PG `payment.process-check.mjs` and restricted D12 suite.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
