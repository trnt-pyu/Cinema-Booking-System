# D-08 — Role B cross-review evidence

Verification date: 2026-11-29 (UTC+07:00). Scope: Cloud Staging Preview; not final integrated acceptance.

- Original PR head: `e49a8c5879e9473afade6b2eab4cbce3e7f11839`
- Integrated main baseline: `8a71c8e488d95e05b7d4f27097045501177ff479`
- Tested source tree: `b6c1fc893e3ffec6cad8a4f58530b979d22fea80`
- Main at final simulation: `6b820aeae569f4bead49c3a02ee20e29a4e4fa9f`
- Simulated merged tree: `914f4f230c865fc5f137ca303a8e79e5f2cd806a`
- Latest simulated merge runtime: **NOT RUN**. CI on the latest merge candidate and cloud deployment of the new revision are pending.

## Results on tested source tree

| Check | Result |
|---|---|
| Configuration and security | 10/10 PASS |
| Production Docker build | PASS; Node 22.22.0-alpine and Swagger npm ci |
| Expanded HTTP smoke | 28/28 PASS in each of three phases |
| Public catalog, unknown/private API dispatch | PASS in local smoke |
| CSP consistency, local HSTS absence, cache policy | PASS in local smoke assertions |
| Controlled migration and verify-only | PASS; 10 applied migrations, no duplicates/pending |
| Failed transactional migration | PASS; intentional failure rolled back |
| PostgreSQL insert/update, rollback, FK and payment key uniqueness | PASS (database-level checks) |
| Seed reruns | PASS twice; tracked catalog and booking/payment rows unchanged |
| Persistence | PASS; three identical tracked-row snapshots after web and database recreation |
| Backend lint/unit | PASS; 170/170 tests |
| PostgreSQL integration | 32/32 PASS (includes D-07) |
| D-06 integration | 1/1 PASS |
| Frontend lint/unit/build | PASS; 131/131 tests |
| Disposable environment cleanup | PASS |
| Final merge simulation | PASS against recorded main; not a runtime test |

Snapshot SHA-256: `646e1818c8c465baff716220d7735c6d55934ec4fc31bac78d001e78ab45872b`.

## Evidence files

| File | Description |
|---|---|
| `00-role-b-source.txt` | Baseline and tested tree |
| `01-role-b-config.txt` | Configuration/security results |
| `02-role-b-db-smoke.txt` | Docker, PostgreSQL, HTTP smoke and restart results |
| `03-role-b-backend-regression.txt` | Backend lint, unit and database integration |
| `04-role-b-frontend-regression.txt` | Frontend lint, unit and production build |
| `05-role-b-regression-summary.txt` | Regression result and tested tree |
| `06-role-b-final.txt` | Final merge simulation; newer main runtime not run |
| `01-role-b-config-security.png` | Configuration/security terminal screenshot |
| `02-role-b-api-and-cache.png` | Public/private/unknown API statuses; header assertions in smoke report |
| `03-role-b-integrated-db-persistence.png` | Database QA and matching snapshots |
| `04-role-b-backend-regression.png` | Backend and PostgreSQL test counts |
| `05-role-b-frontend-regression.png` | Frontend tests and build |
| `06-role-b-final-verification.png` | Final simulation and newer main warning |
| `SHA256SUMS.txt` | Raw evidence file checksums |

Original reports and screenshots are preserved byte-for-byte. No cloud redeploy, latest-merge runtime acceptance, actual rollback, or complete Auth/Booking/Payment E2E is claimed. Historical Role A/C evidence remains unchanged. Review approval remains pending.
