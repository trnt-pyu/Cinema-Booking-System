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
- PostgreSQL helper assertions cover create/retry response consistency, payment mismatch rejection, reconciliation when Payment is already refunded, terminal failed behavior, and D-06 QR lookup isolation.
- The integration test exercises the PostgreSQL schema and shared helper states only. It does **not** call a D-07 Check-in API/service and does not exercise concurrent Cancellation/Check-in transactions.
- The pending-intent guard is not wired into D-07 yet. It must be integrated by Role D in `checkInTicket()` after the shared migration/interface is adopted; D-06 QR rotation/lookup must not call this guard.

Cancellation intent state semantics:

- `refund_pending`: provider processing or outcome unknown; block check-in and retry/reconcile with the same `refund:<paymentId>` key.
- `refunded`: provider confirmed the refund; keep check-in blocked until cancellation finalization marks the intent `completed`.
- `failed`: provider definitively confirmed no refund occurred; reject cancellation, preserve the confirmed booking and valid ticket, and allow check-in. Do not retry the same failed intent automatically.
- `completed`: written in the same transaction that marks Payment refunded, Booking cancelled, Ticket cancelled, and Seats available.

Validation of this follow-up working tree based on PR head `28f5e71` (24 November 2026):

- `npm --prefix backend test` — PASS (142 tests).
- `npm --prefix backend run lint` — PASS.
- `npm --prefix backend run test:integration` — not run locally; `TEST_DATABASE_URL` for dedicated `cinema_test` is unavailable.
- GitHub Actions on `28f5e71`: all 6 checks PASS, including PostgreSQL integration (14/14), OpenAPI, frontend, backend, Docker Compose config, and Compose smoke. These remote checks are for the preceding head, not this follow-up.
- The new intent-retry assertions still require PostgreSQL CI on this follow-up commit. Neither the existing CI nor the helper test is evidence of D-07 Check-in API or concurrent Cancellation/Check-in integration.

The integration test is restricted to a PostgreSQL database named `cinema_test` and rolls fixture changes back.
