# payment module

Payment Service simulation, idempotency/reconciliation and signed cancellation protocol; Core callback uses reviewed contract.

**Endpoints:** POST `/payments/process`, GET `/payments/:bookingId`; internal POST `/payments/refund`, `/payments/booking-history`, `/payments/cancellation-reservations`, `/payments/cancellation-refunds`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Payment-owned `payments`, `payment_refunds`, `payment_confirmation_outbox`, signed receipt/reservation state. Ownership and history path follow merged #161; never query Core tables with restricted Payment credentials.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `payment.*.test.js`, `refund-client.test.js`; PG `payment.process-check.mjs` and restricted D12 suite.

Integrated contract after #161; verify against the exact D13 candidate in [acceptance register](../../../../docs/d13-requirements-traceability.md). This README authorizes no deployment or extra privilege.
