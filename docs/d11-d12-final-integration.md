# A16 + D11 + D12 — integrated acceptance candidate

Refs #158, #121, #122, #161, #170. Integration baseline: merge commit `239ce8d` (reviewed #170 `fec15db` into D base `dbd19df`); main `b517943`. This register supersedes historical draft status, not issue requirements. Prior implementation history is preserved in Git and [independent acceptance](d11-d12-independent-acceptance.md).

## Scope and ownership

- A16: #162/#163/#167 and reviewed #170 deliver bcrypt dual-reader migration, JWT/OTP/session/Origin hardening, shared Zod 4, five-role authorization/ownership, Admin resend and Customer cancellation UI. D wires the already independently verified OTP compensation helper into the merged caller; preserve fresh-account compensation and notification failure classification. Same-process rollback is tested in both settlement orders and across an Admin identity change; not a durable multi-instance compensation queue.
- D11: standalone Express/Nodemailer service, exact signed REST contracts for verification, reset, account-exists, ticket and cancellation, Mailpit, receipt replay/ambiguity, readiness, drain, caller recovery, retention/rotation. No bearer plaintext queue or blind SMTP fallback.
- D12: Ed25519 ≤60s in addition to API key/raw HMAC/timestamp/receipts; restricted Core, Payment and Notification with distinct non-owner logins and no cross-service table grants; C08 signed read and C10 owned cancellation; runtime identity/ACL/timeout checks and actual disposable Compose. Default legacy deployment stays compatibility-only; do not use it as evidence of isolation. Use the restricted overlay and separate migrator for acceptance.
- B11 #159/#165, B12 #168, D13 #160, D10 #99/#42 and S05 release verification remain their own scopes; no production rollout or arbitrary new business contract.

## Evidence register

| Gate | Source and reproducible test | Status |
|---|---|---|
| A16 user security / shared validation | [A16 matrix](security-report-auth.md), auth.cookie/origin/compensation/route-authorization and shared schema parity tests, actual PG and browser | #170 approved and merged; fresh integrated verification required |
| Ownership & customer UI | C08/C10 restricted PG, IDOR 404, browser #111/#114/#117 [evidence](evidence/A-16/browser/README.md) | #170 browser 72 checks (29+30+13) and 7 HTTP IDOR checks; exact integrated CI required |
| D11 signed receiver & actual email | D11 workflow, receiver suite, actual Core/Payment/Notification/Mailpit public Auth PA01–PA10, ticket and cancellation | Actual combined Compose passed on 239ce8d; re-run final HEAD |
| D11 shutdown/recovery | Receipt settlement before destroy, unknown/processing quarantine, replay/conflict, joint C10 and Auth SIGTERM | Actual combined Compose passed on 239ce8d; re-run final HEAD |
| D12 least privilege | restricted ACL/identity manifests, denied SQL, C06/C08/C10, no cross-service grants, actual three-service credential rotation | Restricted QA; final HEAD required |
| D12 timeout, audit, backup/restore | D12 Phase 2/3 and D11 logical restore, dependency/history audit, actual image canaries | Isolated synthetic QA only; final HEAD required |
| User HTTPS and cookie | Actual trusted loopback TLS restricted Core, exact Origin, flags, rotation/logout; browser HTTP | Not cloud HTTPS; final TLS regression required |
| CodeQL | Default setup on #161 and main | 239ce8d failed with 5 high findings; remediation below, do not mark PASS until fresh scan |
| Review / merge | #170 approved; #161 independent review and main merge | Pending; #158/#121/#122 stay open |

## Integrated security scan remediation

On merge baseline `239ce8d`, all 5 Actions workflows passed but CodeQL identified five new high alerts (#63–#67). Candidate remediation:
- #63: local refund fault proxy only admits exact internal JSON routes, uses fixed JSON/nosniff response headers, does not forward HTML/redirect/cookie headers and logs only bounded action labels; local regression.
- #64: exact trusted Origin still required on login, refresh and logout; scope cookie-parser to the refresh credential reader after independent Origin validation (including production HTTPS). Foreign/missing Origin cannot read cookie credentials or call the service. No change to cookie flags, rotation, session-user binding or CORS; do not claim the scanner recognizes this protection until checked.
- #65: account-exists stable UUID HMAC uses an explicit configured-secret KeyObject, never a password; retain byte-identical SHA-256 HMAC and v1 slot label. Password hashing remains bcrypt-HMAC-SHA384 cost 12 or legacy scrypt. No change to receipt ID or stored token format. Follow-up #68: derive the notice recipient from the persisted verified account under the row lock, independently of the registration credential payload; the existing v1 event identity and sender contract are preserved. Fresh scan required.
- #66: explicit protected ticket ingress quota before authentication on check-in/attendees/showtime list, retain existing bounded edge and 120/min/account checks. Both unauthenticated lookup POST routes also have a bounded ingress quota before DB access because the global edge deliberately excludes them; persistent lookup quotas remain unchanged. No new scope or permission.
- #67: IDOR evidence admits fixed status/error outcomes only, never raw response or bearer values.

No exclusions, alert dismissals, reduced assertions or broadened grants. Fresh scan must establish remediation; unresolved findings remain blockers, not automatic false positives.

## Operational limits and final handover

- Use root + notification + restricted overlay; see [runbook](d11-d12-independent-acceptance.md). CI credentials and fixture databases are disposable, not production. D12 role verification rejects wrong identities and excessive grants. Do not migrate/seed with runtime credentials or remove negative legacy C10 SQL denial.
- Retain receipt tombstones indefinitely in this candidate; no TTL purge or blind resend, explicit overlap/retirement of previous receipt key, operator reconciliation of ambiguous outcome. Finite retention and production secret-manager policy require deployment review.
- Isolated same-cluster logical restore establishes parity, not offsite encryption/PITR/RPO/RTO or cloud rollback. D10 final cloud/browser and actual HTTPS remain separate. No account-lock/password-change routes exist; if introduced they must revoke sessions. In-memory quotas and known-unsent state require single-instance restricted deployment until a reviewed distributed mechanism is available.
- Browser evidence for refund lost response after Payment settles remains PostgreSQL only; Chrome on real HTTPS not run (trusted TLS HTTP verified separately). Earlier browser evidence is retained with exact source and environment; no claim of fresh full-browser execution on D's final HEAD.
- Do not close #158/#121/#122 solely from green Actions. Record exact-HEAD required checks and CodeQL, independent review, agreed limits, then merge #161 to main and verify closure/evidence. No review request sent by this change.

## Role B re-review follow-up (after cea7fd2)

- Registration/staff issuance and verify-email fail closed with `AUTH_NOT_CONFIGURED` before hashing/database/delivery if no verification secret is configured. Existing development fallback and restricted dedicated-pepper policy remain unchanged. Uniform HTTP regression covers fresh, verified and unverified account fixtures.
- Ticket lookup now uses a single explicit `express-rate-limit` middleware with bounded fixed-window store across both POST routes; preserves 429/503, Retry-After, no-store/no-referrer and durable per-recipient/IP/OTP quotas. Protected ticket ingress also uses bounded storage; authenticated check-in quota remains separate. Regression covers saturation, no eviction and expiry. D13 shared limiter consolidation remains separate; no CodeQL bypass.
- Shared reset token message localized, legacy/bcrypt comment clarified; lint runner uses Node subprocesses for both original lint scopes without POSIX shell syntax. Removed two unused-variable warnings without changing payment callback payload. Windows execution itself has not been tested.
- Role A's nonblocking expired/exhausted predecessor note: a failed replacement can retain an unverified account with no eligible live OTP; registration can recover. Do not broaden account deletion or revive expired/locked tokens. Browser proof remains tied to the recorded #170 SHA; proxy unit regression is not fresh browser execution.
- Final review and exact-HEAD CI/CodeQL remain necessary. No review dismissal or bypass.
