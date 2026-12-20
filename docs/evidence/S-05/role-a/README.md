# S-05 (#47): Role A evidence

Local Auth, User and Cinema evidence: initial run at `3ba43d4cfc82eae09ca13369a1bc056a3444aef7` on 2026-12-16; later coverage, audit and latency measurements at `f90f52cc316df288966683bc2345b721ee36ac94` on 2026-12-18. `git diff --stat 3ba43d4..f90f52c -- backend/ frontend/` produced no output: those source directories did not change between the two commits. This does not establish equivalence to PR HEAD or final release. The [matrix](acceptance-matrix.md) follows issue #47; whole-system acceptance remains open.

| Acceptance area | Evidence |
| --- | --- |
| Auth/User/Cinema security and authorization | [Security matrix](auth-security-matrix.md), [unit log](backend-security-unit.txt), [middleware log](middleware-unit.txt), [PostgreSQL integration log](backend-security-integration.txt) |
| Coverage | [Coverage and performance results](results.md), [default broad coverage](coverage-report-default.txt), [default services/API threshold](coverage-services-api-threshold.txt), [broad coverage retry](coverage-report-retry.txt), [initial failed run](coverage-report.txt), [services/API log](coverage-services-api.txt) |
| Ma trận nghiệm thu #47 (liên kết) | [Acceptance matrix](acceptance-matrix.md) |
| Auth component tests | [Test names](frontend-components.md), [passing log](frontend-components.txt) |
| Cinema list latency | [Results](results.md), [measurement script](measure-latency.mjs), [new latency log](latency-v2.txt), [first latency log](latency.txt) |
| Database setup | [Migrations and seed log](database-setup.txt), [additional B-12 upgrade attempt](b12-seed.txt) |

Linux x86-64 (kernel 7.0.0-48-generic), Node v24.22.3; CI uses Node 22.22.0. PostgreSQL 17 Alpine ran in a disposable local Docker container. CI's synthetic application secrets and database settings were reproduced locally, except for the host port, without setting `CI` or `GITHUB_ACTIONS`. Both dependency installs used `npm ci --ignore-scripts --no-audit --no-fund`. [Environment record](environment.txt).

The initial migration and seed attempts ran during PostgreSQL initialization and failed with `Connection terminated unexpectedly`; retry succeeded with 37 migrations and 3 seed files. The normal seed includes `02_b12_demo_dataset.cjs`. The extra B-12 upgrade was rejected with `B-12 controlled upgrade rejected: Modern catalogue already present; use S08 modern upgrade or schedule refresh`.

Measured: focused backend and frontend tests, PostgreSQL integration tests, coverage and a single sequential local HTTP latency sample run on synthetic data. No Lighthouse, cloud, real browser, production workload, concurrent load test, independent penetration test, or production latency was measured. RTL uses a simulated DOM. These results do not establish whole-system acceptance or a production service-level objective.

Cleanup: temporary containers and directories from the first run were removed. For the new run, the temporary container and volume were removed; `backend/node_modules` and `backend/coverage` remain.

Production dependency audits: [backend](npm-audit-backend.txt), [frontend](npm-audit-frontend.txt).
