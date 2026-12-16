# Coverage and performance

## Coverage

The [broad retry](coverage-report-retry.log) ran `npm run test:coverage:report -- --testTimeout=15000`: 87 files and 1,342 tests passed. It includes `src/**/*.js` except `src/server.js`, including unexecuted matching files, and uses Vitest unit/contract coverage, not PostgreSQL integration or browser coverage. The first unmodified invocation [failed](coverage-report.log) before producing a report: `Error: Test timed out in 5000ms.` for `tests/auth.password-hash.test.js > password hasher > verifies the right password only with the pepper it was written with` (1 failed, 1,341 passed). The same named test passed in the focused suite and the retry. Concurrent test runs overlapped the initial attempt; the exact cause of the timeout is not established.

| Broad scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| `src/modules/auth` | 91.27% | 87.12% | 88.88% | 94.78% |
| `src/modules/user` | 93.60% | 87.96% | 100% | 96.00% |
| `src/modules/cinema` | 77.66% | 74.14% | 75.43% | 79.51% |
| `src/middleware` | 93.75% | 91.80% | 100% | 96.49% |
| All broad files | 72.47% | 66.72% | 77.09% | 74.27% |

The separate [services/API run](coverage-services-api.log) passed 87 files / 1,342 tests. Its denominator is `src/*app.js`, `src/modules/**/*.{service,controller,routes}.js`, and all `src/modules/notification/**/*.js`; it excludes other files including middleware. It is not the same denominator as the module rows above. The project identifies 60% as the services/API target; the optional threshold script checks lines. All four totals are shown for transparency.

| Services/API total | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Measured | 75.40% | 64.58% | 84.33% | 76.50% |
| Compared with 60% | above | above | above | above |

## Latency

Local, synthetic, single machine, one run; not a production number. Core and PostgreSQL 17 ran on the same host. The [script](measure-latency.mjs) makes only GET requests, sequentially, with 5 warmups and 50 measured requests per URL. Wall time includes receiving the complete response body; nearest-rank percentiles. Each response was HTTP 2xx. The 200 ms comparison below uses p95 and is a local observation, not a load or availability guarantee. See [raw log](latency.log).

| GET path | p50 ms | p95 ms | max ms | p95 vs 200 ms |
| --- | ---: | ---: | ---: | --- |
| `/api/v1/cinemas` | 5.26 | 9.59 | 14.10 | below |
| `/api/v1/cinemas?page=1&limit=10` | 5.17 | 7.00 | 7.50 | below |
| `/api/v1/cinemas?page=1&limit=10&q=cinema` | 4.88 | 7.05 | 7.37 | below |

The first two paths returned 5 of 5 rows; the search returned 0 of 0 in a separate post-run response check, so it measures an empty-result search. The database contained 5 cinemas, 9 rooms, 454 seats, 25 movies and 105 showtimes. The normal seed included the B-12 dataset. The initial Core start failed with `Error: Invalid service key configuration: D12_CORE_PRIVATE_KEY`; the retry used generated in-memory synthetic keys ([server log](server.log)).
