# D-12 Phase 2 — Mandatory security compliance candidate

Refs #122, #47, #123. Baseline `ca9b7872da167306e93fce8f808e48b29013171d` includes D-12 Phase 1 #135 and D-11 Foundation #141. Main CI, Compose and staging passed on this baseline, not proof of the new candidate. Do not close #122 before Phase 3.

## Scope and findings register

Status "existing" means implementation/evidence located, not a new audit PASS. "open" requires owner action or additional evidence. Results of the new CI audit must be read from artifacts, not assumed.

| #122 requirement | Observed implementation / test path | Status and remaining action | Owner |
|---|---|---|---|
| Access JWT 15min, iss/aud/exp/HS256, signature | src/config/auth.js; middleware/auth.middleware.js; auth.security.test.js | Existing; re-run CI. Audit minimum signing-key length against lecturer requirement and startup enforcement; no unreviewed Auth changes | A/D |
| Frontend memory-only access JWT | frontend/src/features/auth/AuthProvider.jsx; auth.restore.test.jsx, auth.cookie-session.test.jsx | React state; sessionStorage holds user ID, not access JWT in this provider. Full storage review and #111 closure pending | A |
| Refresh random/hash, rotation/reuse, logout | auth.service.js; auth.refresh.test.js; integration/auth.security-check.mjs | Existing; logout/lock/password reset semantics and #109 require separate verification | A |
| Cookie flags, CSRF | auth.cookie.js; auth.cookie.test.js, auth.cors.test.js | HttpOnly, strict, restricted path; Secure conditional on HTTPS origin. Cloud HTTPS and all cookie routes pending | A/D |
| Account enumeration & OTP attempts | #110 / PR #132, #109 / PR #133, #139, #140 | Open. Role A has proposed password + OTP and lock-order fixes; do not alter unmerged Auth contract. Timing not measured | A |
| RBAC/IDOR | auth.middleware.js live DB role/assignment/version checks; integration/a07.scope-check.mjs, s05.idor-check.mjs | Existing regression; all route ownership/404 matrix and new C-10/B-10 still pending | A/B/C |
| SQL injection, sort allowlist, Zod | movie.test.js, report.test.js, route schemas | Open: enumerate raw/dynamic queries and test every affected input, no claim of full injection coverage | B/C/D |
| XSS | D11 delivery-templates.js escaping and native tests; React UI | Existing email checks; full SSR review after #125/#142, browser sinks and malicious input tests pending | A/B/D |
| CORS, rate limiting | middleware/api-hardening.js exact origin, bounded capacity; d09-security.test.js, d09-review-v*.test.js | Existing 429/503 regression; distributed rate store/trusted ingress, OTP/reset quotas and all route limits pending | A/C/D |
| Body limit, pagination <=100 | D09 tests; per-module Zod schemas | Open: exhaustive endpoint coverage and 413/limit matrix | B/C/D |
| DB timeout | config/db.js runtime pool startup statement_timeout; integration/d12-db-timeout-check.mjs | Implemented in candidate; CI must prove actual PG cancellation and recovery. Default 10000ms, range 100..60000; migration CLI intentionally separate, no changes to lock order | D |
| Internal timeout, HMAC/replay and Ed25519 | refund-client.test.js; service-token.native.mjs; d12-service-token.test.js; integration/payment.process-check.mjs | Phase 1 merged; verify both D11 and C10 integration in Phase 3 | C/D |
| DTO/PII/no-store/HTTP headers | D06 lookup, D09 logging & hardening, staging preview | Existing scoped tests; full response/log/header matrix and actual HTTPS acceptance pending | A/B/C/D |
| History/source credentials | scripts/d12-compliance-audit.py | New gate scans all reachable blobs in fetched refs + HEAD up to 8 MiB, reports oversize omissions and historical nonexample .env path hashes. Any hit/omission blocks gate for triage; no secrets printed. Not a complete secret detector or unreachable-object audit | D |
| Dependencies | same audit script + standalone workflow | npm audit all tracked npm lockfiles including dev dependencies; high/critical or unavailable audit fails; lower findings reported for owner triage. No auto audit fix | A/B/C/D |
| Runtime/bundle secrets | existing Compose D12 runtime scanner | Existing scoped canaries; verify new HEAD, expand full matrix after Notification/C10 | D |
| Service data ownership | docker-compose.yml uses same DATABASE_URL for Core/Payment | Open: logical ownership is not database privilege isolation. Inventory SQL access and agree DB roles with C/A/B; notification owns separate store; no unreviewed privilege revocations | C/D |
| Final security acceptance | #47, #42, #121, #120 | Open until integrated flows, security findings, real cloud and E2E evidence complete | All |

## Configuration

`DB_STATEMENT_TIMEOUT_MS` optional, decimal integer 100..60000 milliseconds (default 10000). Runtime Core and Payment use the same validated factory. PostgreSQL applies the timeout on each runtime connection, including transactions; timeout does not establish business outcome for remote calls. Long migrations/seeds use the existing separate CLI config. Tune only with measured workload and concurrency evidence.

## Verification

The dedicated Phase 2 workflow adds a real PostgreSQL timeout test and dependency/reachable-history audit. Existing CI, Compose and D08 remain unchanged. Artifacts record actual tested commit and audit summaries. No high/critical finding is silently suppressed; a failing gate needs explicit triage. Full security matrix, data-role implementation and coordinated fixes remain pending. No production certification or claim of Phase 2 complete.

## Initial executed audit (PR #144)

CI run 47648820620 artifact 15987790450 records reachable refs 71, scanned blobs 3019, no credential-pattern hits, nonexample env paths or oversize omissions. PostgreSQL runtime timeout tests 2/2 passed. The actual npm audit reports critical transitive cross-spawn in backend and frontend and moderate direct yaml in staging Swagger. Review the registry advisory/range and non-force remediation proposal; do not infer the known historical advisory for cross-spawn 7.0.6 is the same finding. Frontend lockfile overlaps open #134 and #105; coordinate those owners if a targeted lock update is required. No audit gate is bypassed.

## Targeted dependency remediation

Run 47650218074 artifact 15988460296 generated non-force isolated proposals. Registry audit advisory identifiers for cross-spawn: 1250823 (critical), 1251546 and 1251581 (high), ranges covering locked 7.0.6. yaml advisory 1115556 (moderate; locked 2.8.1). Isolated proposal after audit: zero vulnerabilities for each lockfile. Applied only cross-spawn 7.1.2 in backend/frontend lockfiles and yaml 2.9.1 in staging Swagger manifest and lock. Every changed file's Git blob exactly matches the npm-generated proposal. No other dependency or manifest entry changed. No npm audit fix --force. Full new-HEAD audit and CI remain required. Frontend lockfile also touched by #134 and #105: preserve this one cross-spawn entry on subsequent merges and rerun npm audit, never overwrite those roles' dependency additions.

## Additional source audit / coordinated open findings

Role A's docs/security-report-auth.md records historical audit and unresolved timing, OTP attempt, logout access-token TTL, per-process limiter/proxy and secret separation findings. On merged baseline: auth.service.js skips password verification when no user (#139), registration checks OTP only (#132/#140), logout revokes refresh row but does not invalidate an unexpired access token (#109/reset contract separate); frontend restore persists user ID rather than access JWT. Cookie Secure is conditional on HTTPS origin; verify actual ingress before unrestricted staging. Do not change Auth transaction/order or public verification schema while #132/#133 are under review. Role C's #143 current refund caller does not pass service token; fix in C10 integration, not by relaxing receiver. Record each as OPEN with owner A/C/D, not passed merely because CI succeeds.

### Proposed service ownership decision (review required)

Observed Payment SQL in payment.service.js uses payments, payment_refunds and payment_confirmation_outbox; Core performs eligibility and confirmation through signed REST. Core and Payment still share DATABASE_URL in base Compose, so logical ownership is not a privilege boundary. Propose distinct non-superuser runtime roles, migration owner separate from runtime, explicit grants on each service-owned table and sequences, and negative cross-role DB tests. Inventory shared auth/RBAC and FK requirements before changing grants; do not revoke blindly. Notification receiver draft #145 uses a separate DB/network. Final data-role acceptance remains open with A/C/D.

## Historical fixture triage — 2026-12-10

PR #155 HEAD `9731fb8`, synthetic PR merge commit `5c970f1`, [audit run 48541632657](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/48541632657), [artifact 16403816413](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/48541632657/artifacts/16403816413). ZIP SHA-256 independently matched `cab5a570648110a983bc0de3878e21a5c27567a93282c2d302cf7488e8b2a72f`. History scanned 83 refs / 3434 blobs, 0 oversized omissions, 0 non-example env paths, exactly one manual-ticket-code match. Four tracked lockfiles report zero vulnerabilities.

The matching immutable blob `4270ef4fa20852e0e82a198c6498cffae524a4bd` equals the Guest cancellation UI test file at #143 `a542696`: deterministic repeated hex fixture, fake booking/ticket IDs and example.test address, fake QR, mocked fetch, no production access in the test. Removing a current literal does not remove a reachable historical Git blob. The scanner records this exact object, single expected pattern and single expected synthetic value as reviewedFixtureMatches rather than an unresolved match; all other object IDs, additional occurrences/patterns, env path findings and oversized omissions still block. No raw credential in the report; no history rewrite, blanket path exclusions or disabled gate. Independent review and exact-HEAD CI remain required for this audit policy change. Role C should construct future test-only credentials from segments rather than committing token-shaped literals; modified blobs are not automatically exempt.
