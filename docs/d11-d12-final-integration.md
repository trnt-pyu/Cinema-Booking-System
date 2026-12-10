# D11 + D12 final integration — draft candidate
Refs #121, #122, #155, #156, #157, #133, #143, #158, #160, #99, #42.

Baseline main `dba1abb09cfca520dd836ad28a55393e78db5b8c` (2026-12-10). This is one draft integration PR, not a release or closure of either issue. Continue on the same branch after dependencies merge; no duplicate D13 or D10 implementation.

## Independent implementation in this candidate
- D11: track actual Notification delivery and readiness handler promises. Stop admission before HTTP drain, keep SMTP and DB available until admitted promises settle, even if sockets were forcibly closed. Repeated shutdown shares a single promise. Unproven HTTP closure rejects rather than claiming success; supervisor may still forcibly terminate a stalled process. Existing receipt replay/ambiguity semantics and three endpoints unchanged.
- D12: reusable runtime identity/timeout check with exact login/current role, no elevation flags/membership, no database/schema creation or temp permission; explicit application pool afterCreate opt-in. Exercise on actual restricted QA connections, retaining all existing grants and negative C10 assertion. It is not the full ownership matrix, and runtime composition roots do not enable the option yet.
- New targeted Vitest regression cases plus existing real PostgreSQL QA extensions. Tests are acceptance candidates, not evidence of execution; exact HEAD CI must be checked.

## Gates remaining (not accepted)
| Gate | Required implementation / evidence |
|---|---|
| Auth (#133/#158) | Owner-approved post-commit OTP/reset/account-exists delivery, stable persisted UUID and actual expiry, quota/compensation, non-enumeration; review new endpoints/scopes before enabling. No plaintext OTP/reset token in database, receipt, log or queue. |
| C10 (#143/ADR-016) | Payment-owned signed REST reservation/refund state, atomic completed cancellation claim, preserve lock order, idempotency, recovery and C10/Check-in races; actual restricted C06/C08/C10. No Core payment write/extra read grant, no removal of locking assertion simply to pass. |
| D11 recovery | Durable metadata only where recoverable without storing bearer credentials; unknown SMTP outcome quarantined, no blind retry. Ticket delivery failure/authorized D06 recovery preserved; design retention and key rotation with replay guarantees. |
| D12 deployment | Separate migration/runtime credentials, reviewed inventory, C08 transitional projection replacement, backup/rollback and restricted root Compose three services; no production grants or rollout before blockers cleared. |
| Combined runtime | Auth and successful Customer/Guest cancellation real signed calls through Notification/Mailpit, exact replay/outage/invalid signature/scope/correlation and redaction; joint SIGTERM with in-flight delivery/recovery and bounded supervisor budget. |
| Final verification | Exact-HEAD lint/test/integration/audit, no weak gates, sanitized logs and actual Compose. Independent cross-role review after shared owner changes stabilize. D13 #160 separate; D10 #99 final five business E2E and deployment. |

Do not request review on this draft yet. Do not close #121/#122/#42 or deploy from scoped green CI. See docs/d11-phase2-integration.md and docs/d12-phase3.md for owner agreements and historical evidence.
