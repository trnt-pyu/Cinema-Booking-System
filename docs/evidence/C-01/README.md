# Role C Evidence – C-01/C-02

## C-01 Evidence

The C-01 migration is covered by:

- Migration: `backend/db/migrations/20261124000100_c01_booking_constraints.cjs`
- Integration: `backend/tests/integration/booking.constraints-check.mjs`
- Existing diagrams in this folder.

## C-02 Evidence

The C-02 migration and cancellation-intent helper behavior are covered by:

- Migration: `backend/db/migrations/20261125000100_c02_cancellation_intents.cjs`
- Unit contract: `backend/tests/ticket.contract.test.js`
- Integration: `backend/tests/integration/cancellation.intent-check.mjs`
- The integration test exercises the PostgreSQL schema and shared helper states only. It does **not** call a D-07 Check-in API/service and does not exercise concurrent Cancellation/Check-in transactions.
- The pending-intent guard is not wired into D-07 yet. It must be integrated by Role D in `checkInTicket()` after the shared migration/interface is adopted; D-06 QR rotation/lookup must not call this guard.

Cancellation intent state semantics:

- `refund_pending`: provider processing or outcome unknown; block check-in and retry/reconcile with the same `refund:<paymentId>` key.
- `refunded`: provider confirmed the refund; keep check-in blocked until cancellation finalization marks the intent `completed`.
- `failed`: provider definitively confirmed no refund occurred; reject cancellation, preserve the confirmed booking and valid ticket, and allow check-in.
- `completed`: cancellation is finalized; ticket is cancelled and is not check-in eligible.

Validation at 24 November 2026:

- GitHub Actions for reviewed commit `e76a84f`: backend lint/unit tests PASS; PostgreSQL integration 14/14 PASS; D-06 PostgreSQL integration 1/1 PASS; OpenAPI, frontend, Docker Compose config, and Compose smoke checks PASS.
- This CI validates the current migration and helper-level integration only; it is not evidence of D-07 Check-in API or concurrent Cancellation/Check-in integration.

The integration test is restricted to a PostgreSQL database named `cinema_test` and rolls fixture changes back.
