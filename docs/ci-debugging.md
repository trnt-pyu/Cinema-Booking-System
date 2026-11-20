# D-04 – GitHub Actions CI / Automated Validation

**Owner:** Role D  
**Issue:** #36  
**Scope:** CI, isolated PostgreSQL integration test, Docker Compose smoke test, evidence, troubleshooting.

## 1. Trigger and permissions

- `.github/workflows/ci.yml`: runs on Pull Requests to `main`, pushes to `main`, and manual `workflow_dispatch`.
- `.github/workflows/compose.yml`: same triggers, independently builds and starts the existing 3 services (`frontend`, `backend`, `db`).
- Both workflows use `permissions: contents: read` and timeouts. CI does not deploy or alter production.
- All PostgreSQL credentials in the integration job are disposable **CI-only test values**, not application credentials or external secrets. Never replace them with real production values.

## 2. CI jobs and verification

| Workflow/job | Actions | Required result |
|---|---|---|
| `CI / Backend lint and unit tests` | Node 22.22.0, `npm ci`, ESLint, Vitest | Green |
| `CI / Frontend lint, unit tests and build` | Node 22.22.0, `npm ci`, ESLint, Vitest, Vite build | Green |
| `CI / PostgreSQL integration tests` | Fresh PostgreSQL 17 service, Knex migrations, Node test runner | Green |
| `CI / Docker Compose config validation` | `docker compose config --quiet` | Green |
| `CI / OpenAPI YAML syntax and required endpoints` | PyYAML; parse OpenAPI 3.1 and verify Ticket paths/descriptions | Green |
| `Docker Compose Smoke Test / compose-smoke` | Build/start actual services, health/ready, migrations, reseed, logs | Green |

The OpenAPI check prevents the known three D-03 `description: |` indentation errors from passing silently. Use the provided one-time local helper `support/fix_openapi_d03_indent.py` on the checked-out repository, review its diff and commit `docs/openapi.yaml`. The check validates YAML syntax and required operations; it is not a full OpenAPI semantic validator.

`test:integration` runs `backend/tests/integration/ticket.db-check.mjs` on the dedicated database **cinema_test**. It deliberately refuses other database names; fixture records are rolled back. These tests verify database constraints, **not** D-05 Ticket Issuance, D-06 email or D-07 Check-in business APIs.

The five Foundation/Auth migrations are checked by **name**, not by a fixed total count. Adding a new migration in D-05 or another approved task will therefore not fail CI merely because the migration count is six or more.

## 3. How to inspect a failed GitHub Actions run

1. Open the Pull Request → **Checks**, or repository → **Actions**.
2. Open the run for the exact PR head SHA; look for the **red job**.
3. Expand the **first failing step** (not only the last 'Upload evidence' step).
4. Review stdout/stderr and downloaded **Artifacts** (`d04-backend-checks`, `d04-frontend-checks`, `d04-postgres-integration`, `d04-compose-evidence`).
5. Fix code or workflow on the PR branch, commit and push. GitHub triggers new checks.
6. Do **not** merge until required checks pass; record the run URL in Issue #36.

## 4. Common errors

| Symptom | Likely cause | Verification/remedy |
|---|---|---|
| `npm ci` exits nonzero | Lockfile out of sync | Update matching `package-lock.json` using `npm install` and commit both files; re-run `npm ci`. |
| `eslint` fails | Invalid or unused code / rules | Reproduce `npm run lint` in the relevant directory, fix code/rules properly. |
| Vitest fails | Broken behavior or mismatch with changed contract | Reproduce `npm run test:ci`, inspect the failed assertion, do not delete tests to pass CI. |
| Vite build fails | Dependency/import/bundler issue | Reproduce `npm run build`; verify Node version and imports. |
| PostgreSQL health check fails | Service did not initialize | Inspect the `backend-db-integration` service logs; verify test DB/port and credentials. |
| `knex_migrations` missing | Migrations failed | Check the `Run Knex migrations` step and migration order; never modify migrations already deployed. |
| `23505`/`23503` outside expected assertion | Unique / FK fixture mismatch | Inspect `ticket.db-check.mjs` and current DB constraints; review with table owner. |
| `TEST_DATABASE_URL` rejected | DB not called `cinema_test` | Use a *separate* database named `cinema_test` for tests, never `cinema_dev` or production. |
| `curl: (7)` during Compose smoke | Services not ready or failed | Inspect Compose logs; check backend readiness and database connectivity. |
| `Required migration missing` | Migration absent, renamed or failed | Compare committed migration names with the DB and update workflow **only after** review. |

## 5. Demonstrating failure propagation (acceptance criterion)

Create a **throwaway** branch from the latest main, add one intentionally failing unit test, push and open a temporary PR to `main`. Verify that the `Backend lint and unit tests` job **fails (red)**. Record the Actions link and close the PR **without merge**. Remove the temporary branch after saving evidence. Never put the deliberately failing test into production `main`.

Example test file (temporary only):

```js
import { test, expect } from 'vitest';
test('D04 deliberate negative test', () => { expect(1).toBe(2); });
```

A green run of the final D-04 PR and a red run of this separate negative-test PR jointly demonstrate CI positive and negative behavior.

## 6. Evidence & safety

- Record PR number, SHA, date, workflow run URLs, screenshots and checks that passed/failed.
- Job logs are uploaded as artifacts for a short retention period. Inspect for accidentally logged secrets before sharing artifacts beyond the team.
- Never commit `.env`, SMTP/API credentials, JWT secrets or production database URLs.
- `Docker Compose Smoke Test` uses disposable runner infrastructure. Its `docker compose down -v` cleans **the runner only**; do not run that command against local project data if you need to preserve it.
- CI green does **not** mean Auth/RBAC, Booking/Payment and Ticket E2E are finished. Those require separate integration/E2E tests.

## 7. D-04 deliverables

- `.github/workflows/ci.yml`
- `.github/workflows/compose.yml`
- `backend/package.json` (`test:integration`)
- `backend/tests/integration/ticket.db-check.mjs`
- `docs/openapi.yaml` (three D-03 literal-block indentation corrections)
- `docs/ci-debugging.md`
- CI notes in `docs/testing.md` and `docs/contributing.md`
- GitHub PR, green workflow links, negative-test workflow evidence, screenshots in Tab 10 and Tab 08.
