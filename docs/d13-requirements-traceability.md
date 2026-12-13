# D13 — requirements traceability and acceptance register (#160)

Source: all six images in Project Requirements.zip, sections 1–4. Scope is D13 technical compliance, not overall course grade. Historical baseline #169 `c0d188a` passed 17/17 checks. Current candidate merges main `b63ed9a` (reviewed #161); new checks must be verified on its exact HEAD. The earlier milestone table below is historical, not current acceptance.

## Traceability by original requirement

| ID | Requirement | Owner / source and evidence | State |
|---|---|---|---|
| 1, 2 | React SPA + three Express SOA services; REST/JSON, separate ownership | Core/Payment/Notification apps, #161 restricted role/Compose evidence, #169 runtime inventory; default root not yet compliant | Partial — D13 final bootstrap |
| 1, 2.3 | CSR primary, SSR only share; ES2023/JSX, React19/Vite, Router8/Data Router, Query5, Flex/Grid/Tailwind4/shadcn/Recharts, RHF/Zod | [stack inventory](d13-stack-inventory.md), source/lockfiles; B11 UI architecture/perf, D10 deployed revision | Locked stack inventoried; owner validation pending |
| 2.1 | Guest, Customer, Staff, Manager, Admin | Auth/user RBAC and cinema-scope tests #158/#161; B/C business tests | Reuse A16/C09 evidence, no D13 business rewrite |
| 2.2.1–5 | Setup, registration, Customer booking, Guest booking/lookup, showtime operations | #99 Playwright on actual Compose, #159/#32 targeted regression | Final E2E outside D13; keep existing suites |
| 2.3 | Node22+, Express5 ESM, PG17, Knex3; shared Zod4; bcrypt/jose/cookie-parser/Helmet/CORS/express-rate-limit; pino/pino-http; Nodemailer/qrcode/Mailpit | backend locks, #161 security matrix, #169 limiter/compression; final lock/shared source reconciliation | Partial — integration and final inventory |
| 2.3, 3.5 | OpenAPI 3.1 generated from Zod, swagger-ui-express, Redocly CLI, automatic sync | D13 registry, manifest, Redocly, route inventory; targeted Auth HTTP DTO and Notification signed-contract mutations added | Partial — full final request/response/error parity and generation after #161 |
| 2.3, 3.1 | API key/HMAC/timestamp/service token Ed25519 <=60s; JWT, refresh, RBAC/IDOR, SQL/XSS, Origin/CORS; redaction and secret isolation | #158/#121/#122 security matrix, scoped PG/Compose/CodeQL; preserve all checks | Final D13 revalidation required |
| 3.1 | DoS quotas, pageSize<=100, body cap, statement_timeout/internal timeout, hold abuse | D13 bounded limiter and #161 scoped policies; compression only anonymous catalog GET | Partial — final combined regression |
| 3.2 | CI all tests/PR; >=8 unit cases/module; each main API success/error; RTL >=2; Playwright main flows on Compose; services/api coverage >=60% | D13 coverage reporting and commands, B11 actual cases/scope/threshold, D10 Playwright | Tooling ready independently; final CI/report/threshold separate |
| 3.3 | DB indexes/pagination/pool/no N+1; compression; frontend lazy route, <=250KB gzip, lazy images and Query cache; sample list API <200ms, seat map <100ms, Lighthouse >=80 | D13 compression; B11 actual measured performance/coverage, D10 final deployed flows | No fabricated measurements |
| 3.4 | Mobile-first 360/768/1280, accessible labels/keyboard/alt/WCAG AA, consistent UI; Intl VND/time Asia/Ho_Chi_Minh | B11/C09 UI evidence, A16 browser evidence reused | Owner verification, no D13 UI redesign |
| 3.5 | Validated env, health checks each service, structured correlation; short README each service/module | Existing service startup/security tests; 12 backend module and 3 service READMEs added, final route/schema/ownership sync pending | Partial — final runtime bootstrap + documentation validation |
| 4.1 | Git/PR history, README setup/env/demo roles; cloud SPA and Swagger URL, `docker compose up` auto DB + sample seed; PDF report + <=15 min five-flow video | #160 root bootstrap/tooling; #168 dataset; #99 cloud; #48 report/demo; #123 evidence rollup | Partial — no actual cloud claim or unapproved provider waiver |
| 4.2 | Assessment 40/15/10/15/5/10/5%; optional extensions up to +10%; individual contribution coefficient | #48/#123 final assessment; no predicted grade | Not D13 completion metric |

Optional only: WebSocket, real payment, LLM, Google login, autocannon. 4–5 students and 160 hours total are group requirements. Internal hold/cancel/refund thresholds are not literal teacher thresholds.

## D13 progress rubric (20 equally weighted technical/review milestones)

This is a transparent engineering completion estimate, not a course grade or time estimate. Count 1 only when independently implemented and evidenced, 0.5 when implementation exists but partial integration or validation remains, and 0 otherwise. Re-evaluate on final HEAD after #161. A green old baseline never substitutes for final verification.

| # | Milestone | Baseline score / 1 | Reason |
|---|---|---:|---|
| 1 | Locked D13 dependencies | 1 | Existing exact locks and audit on c0d188a |
| 2 | Core/Payment/Notification mounted REST inventory | 1 | 71/71 on c0d188a, final inventory recheck needed |
| 3 | Zod registry / OpenAPI 3.1 generator | 0.5 | Body generation exists, full responses/adapters incomplete |
| 4 | Deterministic generation + manifest drift failure | 1 | Existing real negative mutation and CI |
| 5 | Redocly + reference/duplicate-key checks | 1 | Both tracked/generated lint PASS on baseline |
| 6 | Swagger UI read-only staging integration | 1 | Existing D08 image/preview smoke |
| 7 | Final runtime request and response/error parity | 0.5 | Partial body/shape checks, new targeted HTTP/headers tests require CI and full integration |
| 8 | Technology inventory/deviation disposition | 0.5 | Locked matrix exists; final shared Zod/cookie-parser/runtime topology pending |
| 9 | Bounded express-rate-limit and account-key behavior | 1 | Existing D13 HTTP tests and prior regression |
| 10 | Safe compression | 1 | Existing public catalog policy and regression |
| 11 | Coverage command, reports and exact-SHA artifacts | 1 | Existing D13 workflow; B11 owns final mapping/threshold |
| 12 | Requirements >=8 unit cases/module correction | 1 | docs/requirements.md corrected |
| 13 | Dependency/history audit and CI reporting | 1 | Existing D12 audit + D13 diagnostic jobs |
| 14 | Bootstrap/seed command and safety guards | 0.5 | Catalog seed registry exists, actual default bootstrap pending |
| 15 | Root Compose starts SPA + Core + Payment + Notification automatically | 0 | Final #161 boundary and root Compose still need implementation/acceptance |
| 16 | Final integrated migrations/seed rerun/readiness/roles | 0 | Requires #161 merge and final D13 actual test |
| 17 | Per-service/module README and traceability | 0.5 | Added current backend docs/matrix; verify against final baseline, complete front-end feature documentation if required |
| 18 | B12/B11/D10 handoff and release scope | 0.5 | Owner boundaries documented; final seed interface and CI handoff need confirmation |
| 19 | Final main sync / exact HEAD CI & CodeQL | 0 | #161 still open; no final integrated candidate |
| 20 | Independent D13 review and merge main | 0 | #169 stays draft, no review request yet |

Total: 13.0/20 = 65% (baseline rubric after additions, pending their CI). All three issue acceptance gates remain incomplete as end-to-end gates. D13's technical scope can be completed before B11/D10 final measured coverage, E2E or cloud, provided the scope is acknowledged in review; those release requirements themselves are not waived. Do not close #160 until reviewed final candidate is merged.

## Finalization candidate

Implementation now includes shared A16 schema registry and internal Payment/Notification body bindings, generated response envelopes and explicit wire adapters, single bounded store, pinned Node24 artifact action, default root bootstrap with actual restricted logins and idempotent seed, and actual Compose smoke. Current check results and revised 20-milestone score will be recorded on PR #169 / issue #160 after exact HEAD verification. No automatic review or merge; no production rollout or owner scope waiver.
