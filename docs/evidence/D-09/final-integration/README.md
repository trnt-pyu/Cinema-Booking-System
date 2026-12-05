# D-09 V4 — integrated local verification (05 Dec 2026)

Refs #41, #98, #103, #104. This update supersedes the pending **local QA** status in the V4 candidate sections of `docs/d09-security.md` and `docs/testing.md`. Earlier V2/V3.1/R5 and Render evidence is historical.

- Previous PR98 HEAD: `bd4ac38dd34760d2390a5675fc5932c635cc377d`.
- Reviewed main / C-06 merge parent: `92900f6e39b6490254f4c0fbdcc06f26403285da`.
- C-06 source HEAD: `cd9712b2ed55246853b39a8ede0c11327f02281e`.
- Exact tested merge tree: `0ffa377bdd96f202555ec3b8d3b29e30c7b2b857` (633 tracked files).
- All 25 QA groups PASS; runner exit 0. V2/V3 worktrees unchanged.

| Local verification | Result |
|---|---|
| Backend unit/contract (39 files) | 347/347 |
| D-09 targeted (7 files) | 51/51 |
| Focused PostgreSQL / Payment / Replay | 32/32 |
| Full registered PostgreSQL integration | 99/99 |
| Separate D-06 | 1/1 |
| Frontend unit (25 files) | 154/154 |
| Strict OpenAPI / local refs / operation audit | 62 operations PASS |
| Migration upgrade / replay key / index / idempotency | 19 migrations PASS |
| Backend and frontend lint / production build | PASS |
| D-08 staging configuration and bundle canaries | 13/13 |
| Isolated Compose startup, Core/Payment/Frontend health, migration/seed and cleanup | PASS |
| Disposable D-08 production-image and restart checks | PASS |

Suite counts overlap. Actual merged-main Payment result/access routes were exercised, including raw HMAC, invalid signature, replay, receipt rollback, concurrent same/different Payment keys, Booking/Ticket consistency, lost response, unknown-outcome backoff and simulator refund/reconciliation. Correlation tests verify server-generated local IDs, separate service identities and an authenticated `parentReqId`, with absent/forged proofs ignored and invalid business HMAC rejected. Secret-related tests and synthetic bundle canaries cover their sampled cases only; not a universal absence-of-secrets guarantee.

## Remaining gates

- GitHub CI on the final pushed HEAD, formal cross-role review (including shared correlation metadata contract) and merge acceptance.
- Notification HTTP receiver is not mounted in the tested baseline. No end-to-end Notification HTTP correlation claim. Existing SMTP behavior is outside this HTTP receiver test.
- Render/production runtime for V4, actual ingress topology, unrestricted Auth, workload/distributed limits and external provider acceptance are not established by local QA. Keep Preview restrictions and do not activate public Auth without approval.
- Issue #41 and Project Done require acceptance and handover; do not close based on this report alone.

## Evidence provenance

- [Verification groups](verification.json)
- [Candidate identity](candidate.json)
- [OpenAPI audit](openapi-audit.json)
- [Selected result excerpts](results-excerpts.txt)
- [Original archive SHA256](SHA256-original-archive.txt)

Original success/failure ZIPs are retained separately. No raw runtime logs, private snapshots, `.env`, real credentials or build output are added in this evidence package.
