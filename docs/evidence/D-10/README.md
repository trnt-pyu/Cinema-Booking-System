# D-10 – QA evidence index (Issue #42)

## Integrated candidate — 15/12/2026

Previous verified PR HEAD `709809ee9e80301d5a5e92c219e5196a23a4553f`, merge-test checkout `e98cf02e7c2ca59d3c5c73596feb78767a9c7ea4`: [21/21 checks](https://github.com/trnt-pyu/Cinema-Booking-System/commit/709809ee9e80301d5a5e92c219e5196a23a4553f/checks), [E2E 16/16, no skip/retry, restart and SIGTERM PASS](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398), [sanitized artifact](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398/artifacts/16871356004), [measured CI and gate evidence](https://github.com/trnt-pyu/Cinema-Booking-System/pull/99#issuecomment-7732664749). Artifact expires 22/12/2026 11:02 UTC; preserve authorized sanitized evidence before expiry. Review-follow-up candidate needs fresh checks. Cloud and final handover are not yet certified.

## Historical Foundation local verification (29/11/2026)

- Repository: `trnt-pyu/Cinema-Booking-System`
- Branch: `feat/D-10-e2e-testing`
- Inspected base: `d37a6c8a66da87f39424548f2e8bed68fce9d0f6` (`main` when the branch was created).
- Scope: local Windows / Docker Desktop / Chromium, disposable QA database, not staging or production.
- Source commit for the successful local run: not yet available (pre-commit local changes). The exact final working tree was not independently inspected.

## Observed results

The initial run (`cinema-d10-e2e-9ac279bbfec2`) reported 10 passed, 1 failed (F06), in 22.3s. Its pasted terminal log is retained as failure diagnosis, not success evidence. F06 sent `search` to GET `/api/v1/movies`, whereas the backend schema accepts `q`; the UI URL uses `search`, and the frontend API client translates it into `q`. The proposed correction changes only the two direct API request parameters in `e2e/tests/catalog.spec.js`. The user reran the suite and supplied a screenshot showing F06 and all other tests passing. The local edited file should be checked in the staged diff before commit.

The subsequent local run (`cinema-d10-e2e-a78ef0ab88e5`) reported **11 passed (22.4s)** with one Chromium worker. Screenshot 02 is the actual observed successful result, not a recreated terminal log.

| Case | Observed status | Scope |
|---|---|---|
| F01 | PASS | Core health, DB readiness, same-origin API proxy |
| F02 | PASS | Guest denied profile and movie mutation |
| F03 | PASS | Legacy ticket lookup does not disclose tickets |
| F04 | PASS | Foreign-origin auth write rejected |
| F05 | PASS | Real catalog API, card navigation, SPA refresh |
| F06 | PASS | Catalog search and empty state after correction |
| F07 (360px) | PASS | Home and catalog fit viewport |
| F07 (768px) | PASS | Home and catalog fit viewport |
| F07 (1280px) | PASS | Home and catalog fit viewport |
| F08 | PASS | Guest redirected from protected route |
| F09 | PASS | Real registration, sandbox email OTP, login, refresh, RBAC, logout |

Docker: four QA services shown healthy; 9 database migrations and 6 seeded movies shown in the successful run. Screenshot 02 shows all four QA containers removed. Screenshot 03 shows no D-10 containers or matching volumes after the run and the other QA projects remain. The successful run's network removal is not visible in the supplied screenshots; verify separately with `docker network ls --filter "name=cinema-d10-e2e-"`. The initial run log does show its own network and volume removal.

Frontend build: screenshot 01 shows a completed build in 2.57s and Docker preflight, with no visible port conflicts on 55173, 53000, 58025. Complete lint and unit test summaries for backend/frontend were not supplied and are not claimed as PASS here. The HTML report command was invoked, but report contents were not supplied. The final run's full terminal log was not supplied; no simulated log is included.

## Remaining gates

- Verify the final local source and staged diff; confirm the `q` correction and preserve the frontend `search` URL.
- Verify network cleanup, complete regression summaries, and the actual Playwright HTML report locally. Add genuine additional evidence if available, after reviewing for secrets. Do not commit generated `e2e/playwright-report/`, `e2e/test-results/`, `.env`, or dependencies.
- D-10 branch CI, review, and merge remain unverified.
- Guest/Customer Booking → Payment → Ticket issuance, Staff Check-in/cinema scope, cloud/HTTPS, Swagger runtime, security integration and final documentation/demo/report remain outside this Foundation result and require integrated verification.
- Keep #42 open; use a reference rather than a closing keyword for this partial scope.

## Evidence index

| File | Provenance |
|---|---|
| [01-frontend-build-compose-preflight.png](screenshots/01-frontend-build-compose-preflight.png) | Original user screenshot; frontend build and preflight |
| [02-e2e-foundation-11-passed.png](screenshots/02-e2e-foundation-11-passed.png) | Original user screenshot; successful 11-test run, service health, DB seed/migrations, container cleanup |
| [03-docker-cleanup-post-run.png](screenshots/03-docker-cleanup-post-run.png) | Original user screenshot; post-run container and volume inspection |
| [01-initial-e2e-10-passed-1-failed.txt](logs/01-initial-e2e-10-passed-1-failed.txt) | User-pasted log; initial failed run and its cleanup (line endings and trailing whitespace normalized only) |
| [SHA256SUMS.txt](SHA256SUMS.txt) | Checksums of the four included evidence files; integrity only, not independent verification of execution |
