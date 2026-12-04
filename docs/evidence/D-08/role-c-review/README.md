# D-08 — Cross-review verification (PR #97)

Verification date: 2026-11-29 (UTC+07:00). Scope: Cloud Staging Preview, not final integrated staging.

- Original PR HEAD: `a7990c439e70173aa34868ebea44b966519266b4`
- Tested local source/index tree: `729a2c8eb46a3b40b0259793435814e14f89dda4`
- Main at merge simulation: `d5d6a6c3496ededb7aafde01a6cc9765f5145f3b`
- Simulated integrated tree: `19c5201068b26a3300dbf5fedfc546007ef6d796`
- Existing cloud deployment observed on Render: `a7990c4` (not the review patch).

## Local verification

| Check | Result |
|---|---|
| Configuration/security policy | 7/7 PASS |
| Controlled one-off migration and verify-only rejection | PASS |
| Migration idempotency | 9 unique applied migrations, no pending migrations |
| Failed transactional migration | PASS; rollback, no applied history entry |
| PostgreSQL INSERT / UPDATE and rollback | PASS |
| FK and unique payment idempotency-key constraints | PASS (database-level only) |
| Two seed reruns | PASS; tracked rows unchanged including edited demo movie and synthetic Booking/Payment |
| Persistence | PASS; matching tracked-row snapshots after web and PostgreSQL recreation |
| Production-image HTTP smoke | 16/16 PASS on each of three runs |
| Backend unit tests and lint | 160/160 PASS; lint PASS |
| Existing PostgreSQL integration suites | 15/15 and 1/1 PASS |
| Frontend tests, lint and production build | 100/100 PASS; lint/build PASS |
| Staged diff and merge simulation | PASS; integrated runtime not tested by merge simulation |

## Existing cloud preview

Initial HTTP 503 was observed; its failed report was preserved. Subsequent warm-up and read-only verification succeeded (13/13 checks). Render logs show application startup and database connectivity. No cloud redeploy or database write test was performed by this verification. HTTP checks do not independently establish the deployed SHA; the dashboard shows `a7990c4`.

## Evidence index

| File | Description |
|---|---|
| `00-static-validation.txt` | Static checks and tested source tree |
| `12-role-c-db-review-local.txt` | Database QA, snapshots, smoke checks |
| `13-role-c-regression.txt` | Full local regression |
| `16-role-c-final-verification.txt` | Staged diff and merge simulation |
| `18-cloud-preview-readonly.txt` | Successful existing-cloud read-only checks |
| `18-cloud-preview-readonly-previous-*.txt` | Preserved failed cloud attempt |
| `19-cloud-verification-summary.txt` | Cloud summary and report SHA-256 |
| `01-config-and-scope.png` | Configuration checks and 14-file patch |
| `02-local-db-qa.png` | Database QA, smoke and cleanup |
| `03-db-integration.png` | Migration, seed, writes and constraints |
| `04-db-persistence.png` | Three matching snapshots |
| `05-full-regression.png` | Backend, PostgreSQL and frontend results |
| `06-cloud-initial-503.png` | Initial HTTP 503 (historical failure) |
| `07-render-runtime-logs.png` | Existing deployment startup logs |
| `08-render-deployed-commit.png` | Render deployment commit |
| `09-cloud-readonly-pass.png` | 13 read-only checks |
| `10-cloud-summary.png` | Final cloud evidence verification |
| `11-final-merge-simulation.png` | Final staged diff and simulation |

## Remaining gates

- CI on the new PR head and its merge candidate: pending until verified.
- Reviewer re-approval: pending.
- Cloud redeployment of the review patch and actual rollback: not performed.
- Backward compatibility must be assessed for each future schema change; transactional failure testing does not prove all rollback scenarios.
- Booking/Payment E2E, concurrent seat holds, callback handling, cancellation/refunds, ticket issuance, and Role A Auth/OTP, cookie/CSRF, RBAC, proxy/IP and SMTP checks remain separate integration gates.

The recorded tree identifies source tested locally before evidence-only additions. Adding these documents and logs changes the final Git tree but not the tested runtime source. Do not treat this evidence as final integrated acceptance.
