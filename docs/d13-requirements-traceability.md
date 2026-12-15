# D13 — requirements traceability and acceptance register (#160)

> **S08 · #177** Đối chiếu các yêu cầu về phân quyền, hồ sơ, catalog, đặt vé, báo cáo và dữ liệu mẫu sau D13 ở [sổ nghiệm thu #177](evidence/S-08/README.md). Kết quả D13 bên dưới chỉ áp dụng cho mốc đã ghi.

Source: all six images in Project Requirements.zip, sections 1–4. Scope is D13 technical compliance, not overall course grade. Current integrated baseline: main `b63ed9a` (#161 merged). First integrated implementation `d37241d` passed actual default Compose and security regressions; contract lint/drift needed correction. `6f4b843` corrected null unions and verified 75 routes, 40 JSON body bindings, 43 runtime schemas, both Redocly lints and 1153 backend tests. The reviewed manifest is the exact generator output from CI job 151123530759. Final verification and reviewer disposition live on #169; the historical 65% table is retained below for comparison.

## Traceability by original requirement

| ID | Requirement | Owner / source and evidence | State |
|---|---|---|---|
| 1, 2 | React SPA + three Express SOA services; REST/JSON, separate ownership | Core/Payment/Notification apps, #161 restricted role/Compose evidence, #169 runtime inventory; default Compose actual smoke job 151122289279 | Implemented; exact final verification on #169 |
| 1, 2.3 | CSR primary, SSR only share; ES2023/JSX, React19/Vite, Router8/Data Router, Query5, Flex/Grid/Tailwind4/shadcn/Recharts, RHF/Zod | [stack inventory](d13-stack-inventory.md), source/lockfiles; B11 UI architecture/perf, D10 deployed revision | Locked stack inventoried; owner validation pending |
| 2.1 | Guest, Customer, Staff, Manager, Admin | Auth/user RBAC and cinema-scope tests #158/#161; B/C business tests | Reuse A16/C09 evidence, no D13 business rewrite |
| 2.2.1–5 | Setup, registration, Customer booking, Guest booking/lookup, showtime operations | #99 Playwright on actual Compose, #159/#32 targeted regression | Final E2E outside D13; keep existing suites |
| 2.3 | Node22+, Express5 ESM, PG17, Knex3; shared Zod4; bcrypt/jose/cookie-parser/Helmet/CORS/express-rate-limit; pino/pino-http; Nodemailer/qrcode/Mailpit | backend locks, #161 security matrix, #169 limiter/compression; main #161 integrated and locked install | Implemented; exact final verification on #169 |
| 2.3, 3.5 | OpenAPI 3.1 generated from Zod, swagger-ui-express, Redocly CLI, automatic sync | D13 registry, manifest, Redocly, route inventory; Auth HTTP DTO and signed Notification checks; Role C review follow-up verifies representative actual HTTP Booking/Payment/Cancellation/Ticket and Role B catalog/report responses | 40 body bindings; response/error schema inventory; explicit manual adapters; targeted HTTP/DTO parity, not exhaustive validation of every possible response; current evidence in #169 |
| 2.3, 3.1 | API key/HMAC/timestamp/service token Ed25519 <=60s; JWT, refresh, RBAC/IDOR, SQL/XSS, Origin/CORS; redaction and secret isolation | #158/#121/#122 security matrix, scoped PG/Compose/CodeQL; preserve all checks | Integrated security/role regression passed on d37241d; final exact HEAD on #169 |
| 3.1 | DoS quotas, pageSize<=100, body cap, statement_timeout/internal timeout, hold abuse | D13 bounded limiter and #161 scoped policies; compression only anonymous catalog GET | Combined limiter/compression/role regression in CI |
| 3.2 | CI all tests/PR; >=8 unit cases/module; each main API success/error; RTL >=2; Playwright main flows on Compose; services/api coverage >=60% | D13 coverage reporting and commands, B11 actual cases/scope/threshold, D10 Playwright | Tooling ready independently; final CI/report/threshold separate |
| 3.3 | DB indexes/pagination/pool/no N+1; compression; frontend lazy route, <=250KB gzip, lazy images and Query cache; sample list API <200ms, seat map <100ms, Lighthouse >=80 | D13 compression; B11 actual measured performance/coverage, D10 final deployed flows | No fabricated measurements |
| 3.4 | Mobile-first 360/768/1280, accessible labels/keyboard/alt/WCAG AA, consistent UI; Intl VND/time Asia/Ho_Chi_Minh | B11/C09 UI evidence, A16 browser evidence reused | Owner verification, no D13 UI redesign |
| 3.5 | Validated env, health checks each service, structured correlation; short README each service/module | Existing service startup/security tests; 12 backend module and 3 service READMEs added, module/service READMEs reconciled after #161 | Implemented; independent review pending |
| 4.1 | Git/PR history, README setup/env/demo roles; cloud SPA and Swagger URL, `docker compose up` auto DB + sample seed; PDF report + <=15 min five-flow video | #160 root bootstrap/tooling; #168 dataset; #99 cloud; #48 report/demo; #123 evidence rollup | Default Compose actual PASS; cloud and final report owned separately; no waiver |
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

## Integrated candidate acceptance

- Gate 1: actual OpenAPIRegistry + OpenApiGeneratorV31; every documented JSON request body bound (35 non-Notification operations + 5 Notification operations), 43 generated runtime schemas. All 75 operations have response metadata, and every documented 2xx/4xx/5xx except no-content statuses must have a JSON schema. The checker resolves references, rejects missing/duplicate routes and tests Auth DTO success/error, Notification signed headers and response metadata, and Payment-history null/enum/field shapes. Manual wire metadata stays explicit for refinements/coercion, headers/security and DTOs not defined as Zod schemas. This is targeted parity, not full generated response parity for all business endpoints; cross-owner review must accept the remaining manual mappings or request further tests.
- Gate 2: default local Compose starts SPA/Core/Payment/Notification, isolated PostgreSQL identities and one-shot migration/seed, real registration/OTP/Mailpit/verification/login, signed adapter replay and forbidden cross-role SQL. Rerun preserves seeded counts, credentials and readiness. See actual job 151122289279 (d37241d). No production rollout.
- Gate 3: coverage reports plus proposed `services-api` mapping and opt-in 60% line threshold command (B11 to confirm scope/metric and enable gate). B12 owns catalog content and D10 owns final five flows/cloud. All module/service README files, root instructions, decisions and requirements traceability reconciled. Final checks, manual-contract review, owner handoff and merge are not inferred from historical CI.

### Current milestone disposition

| Milestones | Score | Basis |
|---|---:|---|
| 1–6 | 6 | Locks, inventory, registry, manifest, Redocly and Swagger implemented; final drift proof pending final exact HEAD |
| 7 | 0.5 | Representative HTTP tests extended after Role C review; independent review of remaining manual mappings still required. Not exhaustive. |
| 8 | 1 | Integrated stack/deviation register; cloud provider acceptance outside scope |
| 9–17 | 9 | Middleware, reporting, requirements correction, audits, default bootstrap/migration/seed, module docs implemented; final CI required |
| 18 | 0.5 | Documented B12/B11/D10 interfaces; owner acknowledgement outstanding |
| 19 | 0.5 | Main synchronized; final exact HEAD checks pending |
| 20 | 0 | Independent review and merge outstanding |

Provisional **17.5/20 (87.5%)** until final checks, owner handoff and review. On all required exact-HEAD checks passing, milestone 19 becomes 1 (18/20, 90%). This rubric measures D13 engineering/review milestones, not course marks. Do not declare 100% or close #160 before its three gates are satisfied.

### Review follow-up

See [the representative HTTP parity matrix](d13-technical-compliance.md#role-c-review-follow-up-representative-http-parity) and the PR for exact-HEAD CI. Single-instance per-process rate-limit deployment is explicit in [deployment.md](deployment.md#d13-rate-limit-deployment-boundary). The proposed separate services/API report is exercised without activating the opt-in coverage threshold; B11 still owns denominator/metric approval and final coverage gate. Historical scores above are not a completion claim for a newer HEAD.
