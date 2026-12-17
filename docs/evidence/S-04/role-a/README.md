# S-04 (#46): Role A evidence

Run on 2026-12-17, Asia/Ho_Chi_Minh, at HEAD `8d57521056da97f8f1201cf0fc49432285f33e23` on branch `docs/S-04-role-a-evidence`. The stated base `3ba43d4` is an ancestor, not HEAD. Local Linux x86_64 (Ubuntu kernel `7.0.0-48-generic`), Node `v24.22.3`, npm `11.19.1`, Docker `29.1.3`, PostgreSQL `17.12` (`postgres:17-alpine`). CI specifies Node `22.22.0`; this is not an exact Node-version reproduction or a CI run. Synthetic CI-equivalent application variables and a disposable local database were used; neither `CI` nor `GITHUB_ACTIONS` was set by this run.

| Run | Measured result | Full log |
| --- | --- | --- |
| Both `npm ci --ignore-scripts --no-audit --no-fund` installs | Both exit 0 | [backend](install-backend.txt), [frontend](install-frontend.txt) |
| Database readiness, migrations and seeds | 37 migrations, 3 seed files; both exit 0 | [database setup](database-setup.txt) |
| Five selected PostgreSQL integration files, `node --test --test-concurrency=1` | 25 passed, 0 failed, 0 skipped | [integration](integration.txt) |
| D-06 ticket lookup, `npm run test:d06:integration` | 1 passed, 0 failed, 0 skipped | [D-06](ticket-lookup-integration.txt) |
| Backend Vitest filename matches booking/cancel/ticket plus route authorization matrix | 17 files, 429 tests passed | [backend unit](backend-unit.txt) |
| Frontend Vitest account, tickets, booking and auth restore | 13 files, 173 tests passed | [frontend unit](frontend-unit.txt) |

D-06's package script runs one test file with `node --test`; it does not include an explicit `--test-concurrency=1` flag. It ran separately after the five-file run. The initial shell exited after the first command group, so D-06 was launched separately; no test was retried. All logs include run date and HEAD. See [acceptance map](acceptance-map.md) for named tests, specific Role A boundaries, and earlier browser evidence.

## Failures, diagnostics and retries

- No selected test failed or was skipped. The backend suite nevertheless printed this diagnostic in a passing check-in rate-limit test (full stack in its log):

  > ValidationError: The 'X-Forwarded-For' header is set but the Express 'trust proxy' setting is false (default). This could indicate a misconfiguration which would prevent express-rate-limit from accurately identifying users. See https://express-rate-limit.github.io/ERR_ERL_UNEXPECTED_X_FORWARDED_FOR/ for more information.

- PostgreSQL readiness probes during initialization returned `/var/run/postgresql:5432 - no response` and `/var/run/postgresql:5432 - rejecting connections`, then `/var/run/postgresql:5432 - accepting connections`; migration and seed were not retried.
- An incidental database diagnostic command was incorrect and returned: `OCI runtime exec failed: exec failed: unable to start container process: exec: "pg_stat_activity": executable file not found in $PATH`. It was not a test and was not retried.
- The requested filesystem cleanup command was refused: `exec_command failed: CreateProcess { message: "Rejected(\"approval request failed\")" }`. The container and its named volume were removed. Verification found `backend/node_modules` and `frontend/node_modules` still present, `frontend/dist` absent, and no coverage directory outside node_modules under backend or frontend. The refused cleanup did not inspect or remove coverage directories nested within node_modules.

## Limits

These local tests measure the Role A entry points, session recovery and selected ownership contracts identified in the map. They include mocked component and unit tests; they do not establish browser behavior on this revision. Browser, live HTTPS, staging, production, independent reviewer rerun, performance and coverage percentages: **not measured**. Checkout, hold, payment simulator, ticket issuance and email belong to other owners; their acceptance evidence must come from those owners. Issue #46's full text was not retrieved, so the map is based on the work items supplied in the request and local documentation, not a claim that its wording has been exhaustively verified.
