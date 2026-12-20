# Coverage and performance

Initial measurements used `3ba43d4cfc82eae09ca13369a1bc056a3444aef7` on 2026-12-16. New coverage, audits and latency used `f90f52cc316df288966683bc2345b721ee36ac94` (2026-12-18).

`git diff --stat 3ba43d4..f90f52c -- backend/ frontend/` returned no output. This establishes unchanged files in those directories between those two commits only; it does not establish final release equivalence.

## Coverage

The sequential default `npm run test:coverage:report` [passed](coverage-report-default.txt): 87 files and 1,342 tests. No retry was needed. The table below shows this default run.

| Broad scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| `src/modules/auth` | 91.27% | 87.12% | 88.88% | 94.78% |
| `src/modules/user` | 93.60% | 87.96% | 100% | 96.00% |
| `src/modules/cinema` | 77.66% | 74.14% | 75.43% | 79.51% |
| `src/middleware` | 93.75% | 92.34% | 100% | 96.49% |
| All broad files | 72.47% | 66.74% | 77.09% | 74.27% |

Earlier run at `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`:

The [broad retry](coverage-report-retry.txt) ran `npm run test:coverage:report -- --testTimeout=15000`: 87 files and 1,342 tests passed. It includes `src/**/*.js` except `src/server.js`, including unexecuted matching files, and uses Vitest unit/contract coverage, not PostgreSQL integration or browser coverage. The first unmodified invocation [failed](coverage-report.txt) before producing a report: `Error: Test timed out in 5000ms.` for `tests/auth.password-hash.test.js > password hasher > verifies the right password only with the pepper it was written with` (1 failed, 1,341 passed). The same named test passed in the focused suite and the retry. Concurrent test runs overlapped the initial attempt; the exact cause of the timeout is not established.

The sequential default `npm run test:coverage:services-api:threshold` [passed](coverage-services-api-threshold.txt), including the 60% lines threshold: 87 files and 1,342 tests. The earlier [services/API run](coverage-services-api.txt) also passed 87 files / 1,342 tests. Its denominator is `src/*app.js`, `src/modules/**/*.{service,controller,routes}.js`, and all `src/modules/notification/**/*.js`; it excludes other files including middleware. It is not the same denominator as the module rows above. The project identifies 60% as the services/API target; the threshold script checks lines. All four totals are shown for transparency.

| Services/API total | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Measured | 75.40% | 64.58% | 84.33% | 76.50% |
| Compared with 60% | above | above | above | above |

## Latency

The [new run](latency-v2.txt) on the tested commit used the same local setup and method described below. Each response was JSON and contained a non-empty `data` array. Pagination showed page 1, limit 10 and one total page for each request. The CineNova query returned four of four matching cinemas; the lists returned five of five. Measured times include JSON parsing.

| GET path | Items | p50 ms | p95 ms | max ms | p95 vs 200 ms |
| --- | ---: | ---: | ---: | ---: | --- |
| `/api/v1/cinemas` | 5 | 6.71 | 11.52 | 21.47 | below |
| `/api/v1/cinemas?page=1&limit=10` | 5 | 5.41 | 8.44 | 9.49 | below |
| `/api/v1/cinemas?page=1&limit=10&q=CineNova` | 4 | 4.26 | 5.49 | 6.09 | below |

### First run: empty-result search

Local, synthetic, single machine, one run; not a production number. Core and PostgreSQL 17 ran on the same host. The [script](measure-latency.mjs) has since been updated for `latency-v2.txt`; the original is available at [dbc2153](https://github.com/trnt-pyu/Cinema-Booking-System/blob/dbc2153/docs/evidence/S-05/role-a/measure-latency.mjs). The original script makes only GET requests, sequentially, with 5 warmups and 50 measured requests per URL. Wall time includes receiving the complete response body; nearest-rank percentiles. Each response was HTTP 2xx. The 200 ms comparison below uses p95 and is a local observation, not a load or availability guarantee. See [raw log](latency.txt).

| GET path | p50 ms | p95 ms | max ms | p95 vs 200 ms |
| --- | ---: | ---: | ---: | --- |
| `/api/v1/cinemas` | 5.26 | 9.59 | 14.10 | below |
| `/api/v1/cinemas?page=1&limit=10` | 5.17 | 7.00 | 7.50 | below |
| `/api/v1/cinemas?page=1&limit=10&q=cinema` | 4.88 | 7.05 | 7.37 | below |

The first two paths returned 5 of 5 rows; the search returned 0 of 0 in a separate post-run response check, so it measures an empty-result search. The database contained 5 cinemas, 9 rooms, 454 seats, 25 movies and 105 showtimes. The normal seed included the B-12 dataset. The initial Core start failed with `Error: Invalid service key configuration: D12_CORE_PRIVATE_KEY`; the retry used generated in-memory synthetic keys ([server log](server.txt)).

## Production dependency audits

`npm audit --omit=dev` reported `found 0 vulnerabilities` for both [backend](npm-audit-backend.txt) and [frontend](npm-audit-frontend.txt).
