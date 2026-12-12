# D11/D12 independent acceptance and manual handover

Baseline main e363473, previous candidate 15432cd. Scope: #121/#122; keep #133, #143, #163, #158, #160 and #42 ownership boundaries. Status in this document describes implementation/evidence required, not automatic acceptance of a later HEAD.

## Logical restore QA
The existing D11 and D12 workflows execute the same isolated restore verifier against their own GitHub Actions PostgreSQL 17 service container. It refuses non-CI execution, non-service profiles, unexpected image/database/user and a pre-existing restore database. Source remains unchanged; a separate database on the disposable cluster receives the custom-format dump. No source writes, no production credentials, no dump artifact; the runner removes the service. Compare every table's row count and deterministic data checksum, public schema relation owners, columns/defaults, constraints and indexes; D12 also compares effective table/column/sequence/database/schema privileges for both restricted roles. D11 requires actual sent/unknown/processing rows. Database-level ACL is explicitly reprovisioned for the D12 target because a non-create dump does not restore database-level ACL. The MD5 aggregate is a synthetic data-parity checksum, not a password or security hash. Same-cluster logical restore does not demonstrate offsite backup encryption, cross-cluster role recreation, RPO/RTO, point-in-time recovery or production rollback. Only sanitized counts and booleans are artifacts.

The initial restore runs proved data parity and (for D12) effective ACL parity, but failed on constraint rendering. PostgreSQL 17 deparsed the original CHECK as an array-level varchar-to-text cast and the restored CHECK as equivalent per-element casts. The verifier now normalizes only the exact simple-literal CHECK form, preserving column, operator, literal values/order and validation/deferral metadata; self-tests reject changed values, columns and operators. All other catalog differences remain failures. Exact new HEAD execution is required before claiming restore acceptance.

## Receipt and credential lifecycle
- Preserve sent, processing and unknown receipts for replay defense. No deletion, automatic resend or mark-sent based on age. A processing receipt may represent an accepted SMTP message with a lost acknowledgement.
- Before receipt-key rotation, stop admission, drain writers, save a protected backup and escrow key material separately. New current and previous keys must be distinct from the API/HMAC keys. Restart only with both keys during overlap. Verify sent replay, changed-payload conflict and unknown/processing quarantine. No automatic second rotation or retirement until caller retry horizon and durable tombstone policy are approved. Rollback to old-only would reject receipts created under the new key; keep both keys while rollback is necessary.
- For runtime credential rotation, keep migration owner separate from Core/Payment logins. Stop affected writers and drain pools, verify a fresh isolated backup, rotate through the deployment secret manager, restart only with the intended role and statement timeout, verify current_user/session_user, permission matrix and business regressions. Existing connections can survive password changes; explicitly drain them. Never expose secret values in logs or evidence. Do not execute this production sequence while restricted C10/default rollout is blocked.
- Recovery remains caller-owned where business payload or bearer credentials are needed. No plaintext reset token, OTP or QR secret in a queue/receipt. Use explicit operator reconciliation for ambiguous delivery, not blind SMTP retry.

## Security traceability (requirements sections 3.1, 3.2, 3.5)
| Requirement | Current source/test evidence | Remaining gate / owner |
|---|---|---|
| Server-to-server API key, HMAC timestamp/event ID, replay | internal-security.js, D09 HMAC/replay, D11 receiver | Exact final HEAD CodeQL; all Auth/C10 callers |
| Ed25519 aud/scope/60s | service-token.js, D11 identity and receiver negative tests | Verify final Payment/Notification scopes after #143; production keys per environment |
| Rate limits, body size, statement_timeout, worker/network timeout | app.js, notification-app.js, db.js, D12 phase2/3 | A09/#133, D13 shared limiter/coverage, final deployment |
| DTO allowlist, generic errors, Helmet, no-store, HTTPS | D09/D11 tests, security-logger.js | Integrated Auth/C10 response and deployed HTTPS; A16/D10 |
| CSRF/CORS, JWT and session security | Auth/D09 existing tests | A16/#133/#163 final integration and browser evidence |
| .env exclusion, secrets not logged, npm audit | D12 audit, D08 staging, D11 sanitized logs | Exact final scan/CI and deployed config review |
| Health, environment validation, correlation | Notification startup/ready, D11 Compose, D09 correlation | Restricted root Compose and actual joint SIGTERM |
| Per-PR tests and security report | CI + D11/D12 isolated restore QA | Final integrated security matrix, 60% coverage and browser E2E (#160/#99) |

No blanket PASS: requirements include user security, technology compliance, and actual deployment that exceed this scoped PR.

## Manual acceptance
1. Open PR #161 Checks on exact latest HEAD. Verify CodeQL has zero unresolved new alerts and all required checks pass; connector does not expose complete check-run/alert paths. Do not disable scanning or dismiss genuine findings.
2. Download sanitized D11/D12 artifacts and confirm restore JSON result PASS for both profiles. No raw dumps/credentials should be uploaded.
3. After #133/#143/#163 and relevant A16 changes merge, sync main and reconcile shared package scripts/lock, role QA, security guard and contract. In particular #143 also edits .github/workflows/d12-phase3.yml: retain its C10 setup/steps and the restore step/artifact paths. Do not replace the entire workflow from either branch. Preserve negative SQL 42501.
4. Use a fresh disposable Compose environment with approved credentials, verify restricted role connections, actual Auth/reset/cancellation Mailpit flows, exact replay, outage, actual process SIGTERM and restart, then record sanitized evidence. Keep C10 deployment gate blocked until this succeeds.
5. Production or cloud backup encryption, role recreation/restore, secret-manager rotation, rollback, HTTPS and browser acceptance require separate authorized environment and operator review. Do not run the CI-only restore tool against production. Reuse the D10 #99 environment for full browser/cloud release checks; D13 remains separate.

## Restricted Compose acceptance candidate (post C10)
The dedicated D12 job provisions a fresh isolated Compose project with a distinct migration owner, two restricted runtime logins, and Notification database credentials. It verifies actual container identity, frontend/REST readiness, network and credential separation, then reuses the C10 joint Core drain/restart suite against the restricted stack. Fixture credentials remain on the disposable CI host; no elevated credentials are passed into a runtime container. It also stops all three services, rotates both runtime passwords, verifies old passwords fail, recreates the services and checks live identities again. This is isolated development Compose acceptance, not production release. The pre-existing C10 negative row-lock assertion remains unchanged. Auth mail and C08 REST-only are separate unresolved gates. Exact-HEAD CI evidence required before marking any gate complete.
