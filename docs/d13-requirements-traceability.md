# D13 — requirements traceability and acceptance register (#160)

> **S08 · #177** Đối chiếu các yêu cầu về phân quyền, hồ sơ, catalog, đặt vé, báo cáo và dữ liệu mẫu sau D13 ở [sổ nghiệm thu #177](evidence/S-08/README.md). Kết quả D13 bên dưới chỉ áp dụng cho mốc đã ghi.

Source: all six images in Project Requirements.zip, sections 1–4. Scope is D13 technical compliance, not overall course grade. Current integrated baseline: main `b63ed9a` (#161 merged). First integrated implementation `d37241d` passed actual default Compose and security regressions; contract lint/drift needed correction. `6f4b843` corrected null unions and verified 75 routes, 40 JSON body bindings, 43 runtime schemas, both Redocly lints and 1153 backend tests. The reviewed manifest is the exact generator output from CI job 151123530759. Final verification and reviewer disposition live on #169; the historical 65% table is retained below for comparison.

## Hợp nhất §1–4 — S-07 vòng 8

Nguồn chính là register này; các hàng RA chi tiết và mapping 45 ID nằm ở [traceability-role-a.md](traceability-role-a.md#đối-chiếu-với-d13-register). Bảng sau chia nhỏ các nhóm D13 ở bên dưới, không khẳng định đã kiểm từng dòng của ảnh đề gốc: bản gốc 6 ảnh chưa có trên nhánh; [requirements.md](requirements.md) là nguồn đối chiếu đã đọc; đã đọc nội dung [issue #123](https://github.com/trnt-pyu/Cinema-Booking-System/issues/123) do người dùng cung cấp; tám nhóm và outcome bên dưới không thay thế bản đề gốc. `Một phần` bao gồm trường hợp chỉ có bằng chứng lịch sử; không chứng nhận HEAD hay nghiệm thu cuối. Audit tĩnh: [SOA/DB/API](evidence/S-07/audit-2026-12-20/soa-db-api.md), [stack/frontend](evidence/S-07/audit-2026-12-20/stack-frontend.md), [ADR/bàn giao](evidence/S-07/audit-2026-12-20/adr-readme-release.md).

| ID | Mục đề | Nội dung | Mức | Owner | Issue/PR | Source | Test/evidence | SHA/runtime kiểm | Status | Action |
|---|---|---|---|---|---|---|---|---|---|---|
| S07-01 | 1–2 | SPA, 3 service, REST và ownership | Mandatory | A/D | #123, #160, #161 | `frontend/src/main.jsx`, `backend/src/app.js`, `backend/src/payment-app.js`, `backend/src/notification-app.js` | Audit SOA/DB/API ở trên | `0fec0c5` đọc tĩnh | Một phần | Chạy restricted integration tại SHA phát hành. |
| S07-02 | 2.1 | Năm vai trò và phân quyền | Mandatory | A/B/D | #158, #161 | `backend/src/middleware/auth.middleware.js` | `docs/evidence/S-07/role-a-integration.txt` | `b0d033c` theo log lịch sử | Một phần | Chứng minh phạm vi từng role tại release. |
| S07-03 | 2.2.1–5 | Năm luồng nghiệp vụ | Mandatory | A/B/D | #42, #99 | `e2e/tests/` | [D10 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) | `8d57521`, 16 PASS/5 flows theo bàn giao; raw log cần đăng nhập | Một phần | Xác minh artifact gốc và chạy release; không suy ra cloud HTTPS. |
| S07-04 | 2.3 | React, router, state, UI, form | Mandatory | A/B | #118, #123 | `frontend/package.json`, `frontend/src/app/router.jsx` | Audit stack/frontend ở trên | `0fec0c5` manifest/source | Một phần | Rà form, route, cache và xác nhận deviation. |
| RA-24 | 2.3 | Context, useReducer và Flux Booking | Mandatory | A/D | #118, #105 | `frontend/src/features/auth/AuthProvider.jsx`, `frontend/src/features/booking/BookingFlowPage.jsx` | `frontend/src/features/booking/booking.ui.test.jsx` | `0fec0c5` đọc tĩnh; test chưa chạy | Một phần | Xác minh Context dùng chung và state machine Booking. |
| RA-32 | 2.3 | Trang showcase UI phục vụ component | Nội bộ; yêu cầu đề gốc chưa xác minh | A | #118, #178 | `frontend/src/app/router.jsx:67`, `frontend/src/features/showcase/UiShowcase.jsx` | `frontend/src/layouts/layouts.test.js` | `0fec0c5` đọc tĩnh; ảnh lịch sử ở chi tiết RA | Một phần | Route render trong test mode; docs/requirements.md:161-165,181-185 yêu cầu component/test, không nêu route công khai. Đề gốc chưa có để kết luận đầy đủ; test nội dung chưa xác minh. |
| S07-05 | 2.3 | Node, Express, PG, Knex, logs, mail, QR | Mandatory | D | #160, #169 | `backend/package.json`, `docker-compose.yml`, `docker-compose.override.yml` | Audit stack/frontend | `0fec0c5` manifest/source | Một phần | Đối chiếu lock/runtime, Mailpit tag và chấp thuận deviation nếu có. |
| S07-06 | 2.3, 3.5 | OpenAPI, Zod, Swagger, Redocly | Mandatory | D/A | #160, #169, #123 | `backend/scripts/d13-route-inventory.mjs`, `docs/openapi.yaml` | [Inventory vòng 8](evidence/S-07/route-inventory-round8.txt); [D13 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) | `0fec0c5` inventory 77/77, `8d57521` CI theo bàn giao; raw CI cần đăng nhập | Một phần | Kiểm parity methods, status, DTO, security và response còn thiếu; inventory không chứng minh mọi schema. |
| S07-07 | 3.1 | Security và service communication | Mandatory | A/D | #158, #161, #122 | `docs/security-report-auth.md`, `docs/d12-service-auth.md` | `docs/testing.md` | Bằng chứng chi tiết xem tài liệu; HEAD chưa xác minh | Một phần | Đối chiếu ma trận và runtime release; HTTPS chưa xác minh – owner D. |
| S07-08 | 3.2 | Unit/API/component và coverage ≥60% | Mandatory | B/A | #159, #165 | `backend/package.json`, `frontend/package.json` | `docs/evidence/B-11/README.md:11-24` | `7a2710b` / CI merge `11f61a1`, services/api lines 76.46% theo báo cáo | Một phần | Kiểm đủ success/error, từng module, coverage SHA phát hành. |
| S07-09 | 3.2 | Playwright Compose năm flow | Mandatory | D | #42, #99 | `e2e/tests/` | D10 job tại S07-03 | `8d57521`, theo bàn giao | Một phần | Raw artifact và release runtime chưa tự xác minh. |
| S07-10 | 3.3 | API timing, index, query plan | Mandatory | B/D | #159, #165, #47 | `backend/db/migrations/20261212000100_b11_perf_indexes.cjs` | `docs/evidence/B-11/README.md` | `7a2710b` theo báo cáo; HEAD chưa đo | Một phần | Kiểm mẫu, phương pháp, EXPLAIN và ngưỡng tại release. |
| S07-11 | 3.3 | Bundle, ảnh, Lighthouse, cache | Mandatory | B/A | #159, #165 | `frontend/package.json`, `frontend/src/app/router.jsx` | [B11 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258); `docs/evidence/B-11/README.md:3` | `8d57521`: 93/93, Lighthouse performance 100 theo bàn giao; raw log cần đăng nhập | Một phần | Đọc artifact, kiểm phạm vi bundle JS+CSS và release, không suy ra a11y toàn diện. |
| S07-12 | 3.4 | Responsive, keyboard, labels, contrast | Mandatory | A/B | #47, #182, #183 | `frontend/src/app/router.jsx` | `docs/evidence/B-11/README.md:3`; `docs/evidence/S-03/role-a/responsive/README.md` | `7a2710b` và evidence S03 theo từng tài liệu | Một phần | Triage target size, rà WCAG AA và thiết bị thật; PR #183 chưa có file trên nhánh. |
| S07-13 | 3.5 | Health, readiness, startup, logs/correlation | Mandatory | D | #160, #161 | `docker-compose.override.yml`, `backend/src/app.js`, `backend/src/notification-app.js` | Audit SOA/DB/API | `0fec0c5` đọc tĩnh | Một phần | Kiểm runtime từng service và correlation xuyên service. |
| S07-14 | 3.5 | ERD, migration, index, transaction, seed | Mandatory | D/B | #123, #168 | `docs/database.md`, `backend/db/migrations/` | Audit SOA/DB/API | `3b3f451` kiểm kê tên bảng và tham chiếu FK/index tĩnh | Một phần | Xử lý lệch ERD/index; rà parity từng cột, constraint và migrate/seed/rollback thực tế. |
| S07-15 | 3.5 | ADR và README module/service | Mandatory | A/D | #123, #160 | `docs/decisions.md`, `docs/services/`, `backend/src/modules/` | Audit ADR/README | `92a0025` đọc tĩnh README, ADR đại diện | Một phần | Rà parity endpoint, bảng, test và các ADR còn lại theo audit. |
| S07-16 | 4.1 | Demo account, repository, deployment, Swagger | Mandatory | A/D | #168, #42, #48 | `README.md`, `docs/deployment.md` | Audit ADR/README | `0fec0c5` đọc tĩnh | Một phần | Cấp tài khoản qua kênh riêng; cloud/HTTPS/Swagger chưa xác minh – owner D. |
| S07-17 | 4.1 | PDF, video ≤15 phút, ký xác nhận | Mandatory | Cả nhóm | #48, #123 | `docs/traceability-role-a.md` mục 7 | Chưa có bằng chứng | Chưa có runtime | Chưa xác minh | PDF – chưa có/chưa xác minh, owner B; video – chưa có/chưa xác minh, owner D; sign-off – cả nhóm. |
| S07-18 | 4.2 | Đánh giá và đóng góp cá nhân | Mandatory | Cả nhóm | #48 | `docs/roles.md` | Chưa có bằng chứng nghiệm thu | Chưa xác minh | Chưa xác minh | Mỗi người tự xác nhận; không suy đoán đóng góp. |
| S07-19 | Mở rộng | WebSocket, thanh toán thật, LLM, Google login | Optional | Cả nhóm | #123 | `docs/requirements.md` mục 5 | Chưa có bằng chứng | Chưa xác minh | Chưa xác minh | Chỉ xem xét sau mandatory; không dùng làm điều kiện giả. |


## Outcome theo tám nhóm công việc của issue #123 — 2026-12-20

Nguồn: nội dung [issue #123](https://github.com/trnt-pyu/Cinema-Booking-System/issues/123) do người dùng cung cấp và review Role D tại `6c6be21`. Nhóm là disposition tổng hợp, không xác nhận từng mandatory trong ảnh đề gốc: bản ảnh chưa được đối chiếu. HEAD đọc tĩnh `3b3f451`; bằng chứng CI theo review Role D, chưa tự đọc raw log, SHA job mới chưa xác minh. Giữ #123 OPEN cho nghiệm thu chung.

| Nhóm task theo issue | ID liên quan | Evidence và SHA | Outcome | Owner | Action / issue |
|---|---|---|---|---|---|
| 1. Requirements Traceability Matrix | S07-01–19, RA-01–45, D13 §1–4 | Register này; [RA](traceability-role-a.md); [backend CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50637293005/job/156249322876) traceability 16/16 theo review, SHA job chưa xác minh | Đạt một phần | A, B, C-nhiệm vụ do A tiếp quản, D | Đối chiếu từng mandatory với đề gốc và owner/evidence; #123, #48. |
| 2. SOA Architecture Compliance | S07-01, 13–15 | [audit SOA](evidence/S-07/audit-2026-12-20/soa-db-api.md); source `3b3f451` | Đạt một phần | A, C-nhiệm vụ do A tiếp quản, D | Xác minh ownership, correlation, diagram và deploy release; #161, #42. |
| 3. API Architecture Compliance | S07-06, 15 | [inventory](evidence/S-07/route-inventory-round8.txt) `0fec0c5`; [D13 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) 77 operations `8d57521` theo D | Đạt một phần | A, B, C-nhiệm vụ do A tiếp quản, D | Đối chiếu từng status, DTO, middleware, security và response; #160/#169. |
| 4. Technology Compliance | S07-04–07, RA-24, RA-32 | [audit stack](evidence/S-07/audit-2026-12-20/stack-frontend.md), manifest `0fec0c5` | Đạt một phần | A, B, D | Kiểm runtime và chấp thuận deviation nếu có; #160, #123. |
| 5. Database Documentation | S07-14 | [audit DB](evidence/S-07/audit-2026-12-20/soa-db-api.md) `3b3f451`; [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) `6d835d3` theo review, chưa đọc artifact | Đạt một phần | A, C-nhiệm vụ do A tiếp quản, B, D | Xử lý sai lệch ERD/FK/index; EXPLAIN và migrate thực tế #47/#183; không coi candidate là release. |
| 6. Frontend Documentation | RA-21–32, S07-04, 12 | [frontend audit](evidence/S-07/audit-2026-12-20/stack-frontend.md), [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) squash `b68845a` từ `3561e13`; [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184) `0d2833e` theo review | Đạt một phần | A, B | Rà state, validation, ảnh desktop/mobile và accessibility release; #182/#184. |
| 7. Security và Testing Documentation | S07-07–12, RA-01–18, RA-21–22 | [D10](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) `8d57521` 16 PASS/5 flows; [B11](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50637298386/job/156249338579) Lighthouse 100 theo D, SHA chưa xác minh; [backend CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50637293005/job/156249322876) 1358 PASS theo D, SHA chưa xác minh | Đạt một phần | A, B, C-nhiệm vụ do A tiếp quản, D | Map từng yêu cầu security/test, coverage, performance vào đúng artifact và SHA; #159/#165/#99. |
| 8. README và Deployment Documentation | S07-15–18, RA-45 | [audit README](evidence/S-07/audit-2026-12-20/adr-readme-release.md) `3b3f451`; README dòng 15–35, 175–195 | Đạt một phần | A, B, D | Sửa lệch README; cloud/HTTPS, rollback chưa xác minh – D; PDF chưa có – B, video chưa có – D; #42/#48. |

SHA #184 có thể thay đổi sau merge main; #183/#184 còn mở theo review. Không dùng kết quả trên để chứng nhận HEAD hay sign-off nhóm.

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


## S-07 cập nhật tài liệu 4C

Các hàng S07-04, RA-24, S07-07, S07-15 và S07-16 ở bảng chính vẫn **Một phần**: xem [audit frontend](evidence/S-07/audit-2026-12-20/stack-frontend.md) và [audit README/release](evidence/S-07/audit-2026-12-20/adr-readme-release.md). Đã bổ sung README backend/frontend, kiểm tên biến example, dẫn nguồn số đo lịch sử và Preview/Swagger; không có kiểm thử runtime hoặc xác nhận release. Security/performance S-05 ở [PR #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183), candidate lịch sử `9786015`; SHA review mới `6d835d3`, PR còn mở theo review; evidence PR chưa có trên nhánh. PDF – owner B; video/cloud/HTTPS – owner D; sign-off – cả nhóm: chưa có/chưa xác minh. Đã đối chiếu nội dung issue #123 được cung cấp; chưa đối chiếu độc lập toàn bộ ảnh đề gốc. Ma trận này vẫn là nguồn chính, không tạo register thứ hai.

## Evidence liên kết và giới hạn hiện hành — 2026-12-20

- [D13 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934): Role D báo đã đọc log, 77 operations tại main `8d57521`; Role A chưa tự đọc log CI. [Inventory cục bộ](evidence/S-07/route-inventory-round8.txt) tại `0fec0c5` là phép kiểm riêng. Cả hai chỉ đối chiếu inventory, không chứng minh mọi response, schema hay quyền.
- [B11](evidence/B-11/README.md) dòng 11–24 ghi coverage services/api 76.46% lines tại `7a2710b`/merge `11f61a1`; [B11 job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) trên `8d57521` được Role B báo 93/93 browser QA và Lighthouse performance 100; Role A chưa tự đọc raw CI. Các số không đại diện HEAD PR này.
- [D10 job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) được bàn giao 16 PASS, năm flow tại `8d57521`; không chứng minh cloud HTTPS. [A-11 #179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) đã squash merge main `b68845a`, head trước merge `3561e13` theo review và git; [S-04 #184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184) `0d2833e`, [S-05 #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) `6d835d3`: còn mở theo review, SHA tại thời điểm review; snapshot lịch sử lần lượt `53728f8`, `a28cfcd`, `9786015`; artifact #183/#184 không có trên nhánh. Job mới [#179](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50630122483/job/156226785895) và [#184](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50630140559/job/156226842047) theo review Role D; #184 được báo 16 PASS gồm E2E-03/04. Chưa tự đọc raw log hoặc xác minh SHA job. [S-03 #182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) merge `75518ad`; [audit responsive](evidence/S-03/role-a/responsive/README.md) có trên nhánh.
- Các gap và action: target size/contrast RA-22 (#182/#183); coverage, endpoint success/error và performance release S07-08/10/11 (#159/#165/#47); parity OpenAPI S07-06 (#160/#169); cloud HTTPS/Swagger và rollback runtime chưa xác minh – owner D (#42/#48); PDF chưa có – owner B, video chưa có – owner D, sign-off chưa có – cả nhóm (#48). Dùng issue và harness hiện có; không coi tài liệu này là xác nhận release.

- [B11 job mới](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50637298386/job/156249338579): Lighthouse performance 100 theo review D; [backend CI mới](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50637293005/job/156249322876): traceability 16/16 và backend 1358 PASS theo review D. Chưa tự đọc raw log hoặc xác minh SHA chạy; không suy ra kết quả HEAD.
