# Role C Evidence – C-01/C-02

## C-01 Evidence

The C-01 migration is covered by:

- Migration: `backend/db/migrations/20261124000100_c01_booking_constraints.cjs`
- Integration: `backend/tests/integration/booking.constraints-check.mjs`
- Existing diagrams in this folder.

## C-02 Evidence

The cancellation-intent persistence and D-07 guard are covered by:

- Migration: `backend/db/migrations/20261124000200_c02_cancellation_intents.cjs`
- Unit contract: `backend/tests/ticket.contract.test.js`
- Integration: `backend/tests/integration/cancellation.intent-check.mjs`

Validation at 24 November 2026:

- Backend lint: PASS
- Backend unit tests: 142/142 PASS
- PostgreSQL integration: not rerun locally because no isolated `cinema_test` credentials/connection were available
- Docker CLI: unavailable

The integration test is restricted to a PostgreSQL database named `cinema_test` and rolls fixture changes back.
