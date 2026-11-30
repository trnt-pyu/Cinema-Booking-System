# D-09 verification evidence

Status: **Local QA PASS (11/11 command groups); final integration pending.**

- Verification date: 28/11/2026 (GMT+7), 21:15:50–21:17:41.
- Baseline main: `b99d852d8dce434fab8f7eebef0a60c1ec8a14ad`.
- Tested source commit: `deb98122b02648245f7a0c669ca3f2f2f9fa9677`.
- Tested Git tree: `3e24ea59e0819f017ff4054e7a3abb52685a7622`.
- Dependencies: Pino 10.4.0 and pino-http 11.0.0; lockfile verification passed.
- PostgreSQL QA uses the isolated `cinema_test` database.

## Evidence files

| File | Description |
|---|---|
| [01-local-qa-report.json](01-local-qa-report.json) | Original QA report fields and results, formatted as UTF-8 JSON. |
| [02-tested-git-tree.png](02-tested-git-tree.png) | Terminal showing the staged source tree before commit; tree matches the QA report. |

## Local automated verification

| Verification group | Result |
|---|---|
| Ignored secret paths and locked dependencies | PASS |
| Compose configuration | PASS |
| Isolated image build and dependency install | PASS |
| Backend lint | PASS |
| D-09 HTTP and HMAC unit suites | PASS |
| Full backend unit tests | PASS |
| Isolated PostgreSQL startup and migrations | PASS |
| D-09 PostgreSQL replay regression | PASS |
| Full PostgreSQL integration | PASS |
| D-06 persistent OTP security regression | PASS |
| Frontend lint, unit tests and production build | PASS |

These are eleven command groups, not eleven individual test cases. The JSON records group outcomes, not individual test counts or raw logs. The report was generated before the source commit; the application script verifies that commit's tree matches the report before writing documentation.

## Verification boundaries

- HMAC verification and durable replay handling passed at helper/fixture level, including the PostgreSQL replay suite. Real internal Payment/Notification endpoints and provider webhook E2E remain pending.
- Existing D-06 persistent OTP regression and full backend/frontend regression passed on the tested baseline. D-07/D-08 and A-08 integrated verification remain pending.
- Local redaction and secret-path checks are not a complete deployment security audit. Cloud bundle, proxy attribution, distributed rate limiting and real HTTPS integration remain pending.
- Final PR CI and reviewer sign-off remain pending. No new manual cloud or production verification is claimed.

Only synthetic QA data is used. Do not publish database URLs, passwords, bearer/refresh tokens, OTP/QR credentials, internal API keys, HMAC secrets/signatures or raw exceptions. See [security design](../../d09-security.md).

## Independent PR98 cross-review evidence

- [Historical local candidates](cross-review/README.md) — original reports, checksums, pinned dependency scope and limitations.
- [Final independent PR QA](final-pr98/README.md) — generated after QA of PR #98 plus reviewed main.

A successful independent PR run is not approval of pending dependency integration. Review decisions remain with reviewers.
