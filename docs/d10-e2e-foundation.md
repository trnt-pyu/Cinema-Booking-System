# D-10 – E2E Foundation (Issue #42)

> Historical record (29/11/2026): this document preserves the original 11-case Foundation and four-container scope. The current S08-integrated runner has seven runtime containers and **16 mandatory Playwright cases (11 Foundation + five business flows)**. Use [current QA instructions](d10-qa-infrastructure.md) and [candidate evidence](evidence/D-10/README.md), not historical fixed ports or commands below. [Integrated CI on 709809e](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398) passed 16/16 and lifecycle; subsequent changes require fresh CI.

Baseline inspected: `d37a6c8a66da87f39424548f2e8bed68fce9d0f6` (`main`, 29/11/2026).

This phase introduces real Chromium browser and HTTP tests on a disposable QA stack. It does not complete Issue #42. No Booking, Payment, Ticket issuance or Staff Check-in stub is counted as a successful business flow.

## 1. Isolated environment

- Compose file: `docker-compose.e2e.yml` (standalone, not an override of the development Compose file).
- QA project: a new `cinema-d10-e2e-<random>` per invocation. The database `cinema_e2e` uses a project-scoped named volume; its port is not published. No host bind mount of backend/frontend or existing DB volume.
- Frontend Vite SPA: `http://localhost:55173`; API direct: `http://localhost:53000`; Mailpit HTTP: `http://localhost:58025`. All published ports bind to loopback; SMTP port 1025 is internal. Do not run simultaneous QA stacks on these fixed ports.
- Runner generates per-run QA-only database password, JWT secret, verification pepper and distinct Ed25519 Core private/Payment public keys in process environment, not on disk. The Payment process is not started in this foundation scope; its private key is not supplied to Core. No cloud secrets or real SMTP account are required.
- Current backend Dockerfile and frontend Dockerfile are reused. Backend runs all migrations and the existing demo catalog seed before startup; the runner prints actual migration names and movie count. Mailpit receives synthetic QA messages addressed to `example.test` from `no-reply@cinema.test`.
- The runner removes only its own Compose project/volume in `finally`. It does not call `docker compose down` for the default development project. If interrupted forcefully, use the printed QA project name for manual cleanup, never the dev/staging project.

## 2. Commands

Prerequisites: Node.js >=22.22.0, npm, Docker Desktop (Linux containers) and Docker Compose V2 supporting `--wait`. In PowerShell from repository root:

```powershell
Set-Location e2e
npm.cmd ci --no-audit --no-fund
npx.cmd playwright install chromium
npm.cmd run test:list
npm.cmd run test:qa
npm.cmd run report -- qa-runs/<project>/playwright-report
Set-Location ..
```

On Linux CI use `npx playwright install --with-deps chromium`. Optional local visible browser: `npm.cmd run test:qa -- --headed`.

`test:qa` starts Compose, waits for health, runs Playwright, then tears down the QA stack. It returns nonzero on failed infrastructure, tests or cleanup. `test` is only the raw Playwright entry point and assumes that the disposable stack is already running on the fixed ports; use `test:qa` for normal execution. `test:list` discovers tests without running them.

## 3. Test matrix (planned assertions, not execution results)

| ID | Assertion | Type |
|---|---|---|
| F01 | Core health and PostgreSQL readiness directly and via SPA proxy | HTTP |
| F02 | Guest profile access and movie mutation denied (401) | HTTP |
| F03 | Legacy ticket lookup returns 410/no-store without ticket data | HTTP |
| F04 | Untrusted Origin login rejected (403) | HTTP |
| F05 | Actual seeded movie API, visible card, detail navigation and reload | Browser + HTTP |
| F06 | Real API search returns expected result/empty state | Browser + HTTP |
| F07 | Home and catalog do not overflow at 360, 768, 1280 px (three cases) | Browser |
| F08 | Guest visiting admin route redirected to login | Browser |
| F09 | Register, receive actual sandbox OTP, verify, login, profile, HttpOnly/SameSite cookie, explicit refresh rotation, Customer API RBAC, logout and Customer UI RBAC | Browser + HTTP |

The suite contains 11 test cases (F07 has three viewports). All are required to execute; no skips, mocked business responses, synthetic success responses or retries hiding failures. Browser tests run against the same real QA database as HTTP tests. External poster rendering is not asserted. F09 tests rotation through the HTTP request, not the frontend's background refresh timer. Local HTTP cannot demonstrate the Secure attribute over HTTPS. Fixture registration is real and creates a unique customer per run; no direct database insertion or fake token.

## 4. CI and reporting

`.github/workflows/e2e.yml` runs on PRs and pushes targeting `main`, and manual dispatch. It installs locked dependencies and Chromium, runs the same disposable-stack runner and uploads the generated HTML report when present. It does not replace `ci.yml` or `compose.yml`. Existing OpenAPI validation remains in `ci.yml`.

The HTML report and test-results are ignored by Git. Auth traces, screenshots and video are disabled to reduce credential exposure. Only QA test data should ever appear in the report; review it before sharing. No runtime log or test PASS claim is embedded in this source delivery.

## 5. Deferred acceptance

- Role C: actual seat availability, hold, Booking, Payment, Ticket issuance, Guest/Customer booking and cancellation; verify all with real API/database after integration.
- D-07 PR #88: Staff check-in, duplicate/invalid/cancelled tickets, cinema scope, audience list and real camera where required.
- D-08 PR #97: production-like Compose/preview build, runtime Swagger/OpenAPI UI, HTTPS and current cloud URLs. Existing `main` app does not mount Swagger, so no synthetic 200/skip test is added.
- D-09 PR #98: integration/security logging, replay/HMAC and rate-limit acceptance. Reconcile tests with the approved contracts after merge.
- Final README/deployment/testing documentation and report handoff are pending integration. This additive document avoids overwriting shared docs while those PRs are open.

Keep Issue #42 open. Rebase or merge updated `main` according to the team workflow, resolve changes with relevant owners, rerun every relevant check and add the remaining real E2E tests on the same D-10 branch. Never treat a green foundation suite as final acceptance.

Dependency lock metadata: Playwright 1.56.1 registry URLs and integrity fields were cross-checked with public npm lockfile records; the local package install itself must be verified by `npm ci` before commit. Mailpit image version is pinned to `v1.34.0`.
