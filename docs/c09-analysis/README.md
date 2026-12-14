# C-09 — Integrated business regression and acceptance

Issue [#32](https://github.com/trnt-pyu/Cinema-Booking-System/issues/32) · PR [#176](https://github.com/trnt-pyu/Cinema-Booking-System/pull/176) · supersedes #175. Owner: Role D after Role C withdrawal. Updated 2026-12-14.

## 1. Integration and scope

Synced main `837372000adb1cb3a514605d1799c4dbaa91b066` after B11 #165 (squash merge `837372000adb1cb3a514605d1799c4dbaa91b066`, reviewed HEAD `c75c1b1`). B12 #173, D13 #169/#172, D11/D12 #161 and C10 #143 are already merged. Git history preserved; no overlap between the three original C09 paths and B11 delta. Changes: C04 TTL/replay and C10 cutoff/refund linkage regressions, one test-only A07 race correction described below, and this evidence index. No production code, migration, API/DTO, data grant or B11/D10 harness change. No separate E2E harness. Keep #32/#120 open until shared #99 acceptance; PR review and merge may proceed independently of that issue closure.

### Previously verified C09 candidate

[HEAD `9a6dc31` checks](https://github.com/trnt-pyu/Cinema-Booking-System/commit/9a6dc31aed9232c534aba97c387d68bd857327e3/checks): 19/19 SUCCESS, merge checkout `583895319bb74ecfc1d4401f2d9af0218b46620f` on main `7a00a8e`. [PG log](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49271135285/job/151589382426): 184/184 + D06 1/1 + D11 1/1, zero failed/skipped; explicit TTL and cutoff PASS. [Restricted suites](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49271135117/job/151589380800): C06 25/25, C08 1/1, C10 3/3. [Actual restricted Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49271135117/job/151589381298): separate identities, negative SQL, Auth/Notification/Mailpit, real C08 HTTP before/after C10 refund, joint Ticket/Notification drain, replay/restart/recovery PASS. Expected legacy direct Payment row lock 42501 is a negative boundary check, not a successful legacy deployment. Superseded #175 `61887fb` also passed [19/19](https://github.com/trnt-pyu/Cinema-Booking-System/commit/61887fbacbd461276a5dc77c6ca93622eb9cde7f/checks), PG 184+1+1; history preserved.

### Post-B11 main observation: A07 race

[Main PG job 151632007753](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49283480653/job/151632007753) observed 182/183 PASS, one failure at `a07.rbac-check.mjs:138`: concurrent Admin demotion returned 200 + 401, rather than expected 200 + 403. D06/D11 supplemental 1/1 each passed. Not a clean main PG result. Source review: `auth.middleware.js` rejects stale role/authorization_version with 401 UNAUTHORIZED; `admin-user.routes.js` rechecks actor under locks and returns 403 FORBIDDEN_ROLE when a request passed authentication but lost the race. Both denial points are legitimate; 200+200 is not. The test now requires exactly one success, the specific denial code, surviving Admin and demoted Customer with unchanged/incremented authorization_version respectively, revoked old token 401 and surviving token 200. This is a shared authorization regression correction, not a change to security semantics; Role A independent review requested. Do not accept arbitrary non-200 statuses. New CI must validate the correction.

## 2. Business regression matrix

The following suites are under `backend/tests/integration/`; evidence is previous C09 PG/role-isolation/Compose above until the new candidate completes. Test names and assertions are more stable than shifted line numbers. No historical PASS is claimed as a new candidate run.

| Gate | Suite and assertion | Verified status before sync |
| --- | --- | --- |
| C03 availability | `booking.seats-check.mjs`: real seat state, expired hold read does not mutate, unknown showtime 404 | PASS |
| C04 atomic hold | `booking.hold-check.mjs`: 201/409 competing same seat, atomic rollback for sold seat, reciprocal couple selection, expiry/release and ownership | PASS |
| C04 TTL | `C09: multi-seat hold is bounded to ten minutes and replay does not renew expiry`: DB-clock bracket, 600s, two seats, reversed IDs/case-normalized replay, shortened persisted expiry, no duplicate rows | PASS |
| C05 checkout | `booking.creation-check.mjs`: Guest/Customer validation, server-computed combo/seat price, persisted 183000 VND snapshot, invalid product/price and changed payload 409 | PASS |
| C06 confirmation | `payment.confirmation-check.mjs`: signed callback, binding/amount, invalid HMAC, conflict/replay, expiry/failure, atomic Ticket issuance | PASS |
| C06 simulator | `payment.process-check.mjs`: Customer/Guest capability, success/failure, expiry compensation, lost response/recovery, concurrency same/different key, one Payment/Ticket; C06 restricted 25/25 | PASS |
| C08 history | `booking.history-check.mjs`: foreign owner 404, manager cinema 403, DTO/secret exclusion, history and pagination; restricted C08 1/1 and actual REST before/after refund | PASS |
| C10 cutoff | `booking.cancellation-check.mjs`: DB clock 119/121 minutes; reject without reservation/refund/mutation; full authoritative amount, consistent Booking/Payment/Ticket/Seat; replay | PASS; strengthened refund ID/key/timestamp and identical reservation/refund/response assertions require new CI |
| C10 recovery | Same suite: Guest OTP, lost response, pending/definitive failure, one refund, check-in race, notification retry/quarantine and fair recovery; signed restricted 3/3 | PASS |
| D05/D07 | `ticket.issuance-check.mjs`, `ticket.checkin-check.mjs`: one ticket per booking seat, rollback, duplicate/foreign/invalid ticket, cancellation race | PASS |
| B12 | `b12.seed-acceptance-check.mjs`: catalog/price/seat/combos, real Core/Payment, checkpoint/fallback, exact reports and 3 check-ins with Mailpit API stand-in | PASS within PG profile; actual B12 runner with real Mailpit not verified |
| A07 | `a07.rbac-check.mjs`: assignments/revocation and concurrent admin demotion | Main race assertion FAIL as above; corrected test pending new CI |

Policy: 600-second hold, >=120-minute cancellation, 100% refund are agreed internal business rules; not numerical thresholds in the original course specification. Payment owns reservation amount; `payment_refunds` stores ID, stable key, status and refunded_at, not a separate amount. Refund linkage checks ensure the intent and reservation reference the same successful refund and the replay cannot change either durable row. No sleeps, no production DB.

## 3. B11 evidence now integrated

B11 HEAD `c75c1b12078b15149124d998d753066dd468f487` / CI checkout `d1d8b47c706e16fb93c3e4ecf3e981a95be23578`: [20/20 checks](https://github.com/trnt-pyu/Cinema-Booking-System/commit/c75c1b12078b15149124d998d753066dd468f487/checks), [CI run](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125816), 1310/1310 backend (85 files), 518/518 FE (47 files), PG 183+1+1, browser assertion 7/7. B11 source now in main; new C09 CI must confirm combined results. Main push PG failure is recorded above, not omitted.

### Coverage — services/API scope

Command `npm run test:coverage:services-api`: `src/*app.js`, module service/controller/routes and Notification module. Threshold statements/lines >=60%; report all four metrics; no PG/native/E2E counted as Vitest coverage. [Coverage job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125854/job/151627380221) · [raw artifact](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125854/artifacts/16749890365).

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Services/API total | 75.40% | 64.55% | 84.11% | 76.46% |
| Booking | 45.16% | 39.56% | 60.36% | 46.29% |
| Payment | 57.75% | 46.93% | 72.58% | 60.20% |
| Ticket | 81.68% | 67.42% | 91.30% | 83.89% |

Total threshold PASS on B11; module percentages descriptive, not separate 60% gate. B11 [unit/operation matrix](https://github.com/trnt-pyu/Cinema-Booking-System/blob/837372000adb1cb3a514605d1799c4dbaa91b066/docs/evidence/B-11/README.md) maps Booking 13, Payment 36, Ticket 14 meaningful unit cases and success/error operations with PG integration distinguished from Vitest/contract. Reuse `SeatMap.test.jsx`, `ShowtimeSeatMapPage.test.jsx`, `booking.ui.test.jsx`, `booking-flow.reducer.test.js`, `BookingPages.test.jsx`, `TicketDetailPage.test.jsx`, checkout/ticket API tests; no duplicate coverage.

### Performance/query

[Exact B11 PG benchmark](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125816/job/151627381026) · [artifact](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125816/artifacts/16749246900): isolated DB, 25 films/5 cinemas/9 rooms/454 seats/105 shows/5968 seat states/1 booking; 6/6 PASS, max list p95 9.93ms (<200), seat p95 3.30ms (<100), compression and EXPLAIN/index evidence. Historical [restricted QA](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49138920231/artifacts/16686568179), `928e881`: 150 films/300 shows/14400 states/300 bookings, 3 warmups/20 samples, signed Payment REST, seat p95 6.28ms, max list 10.86ms; migrator five indexes clean/upgrade/rollback/reapply and unchanged ACL/data. Isolated benchmark is not restricted REST. Preserve B11 raw dataset, timing method, index/pagination/pool evidence; C09 does not alter queries. Rerun CI on combined candidate.

### Browser and accessibility

[B11 live browser job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125816/job/151627380979) · [artifact](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49282125816/artifacts/16748609313): Lighthouse Performance/Accessibility/Best Practices 100, cold JS 140878 bytes gzip (137.58 KiB), 60/60 CDP route/content/API checks, 7/7 false-pass guards. Checkout at 360/1280, payment screen at 1280 through hold; fixture Ticket OTP lookup at 360/1280 using in-memory Notification client; customer booking history 360/768/1280. This is actual PG + Core + Payment + SPA, **not** completed payment/email or full three-service Playwright. Full responsive for all checkout/detail states, exact VND/TZ and WCAG AA beyond sampled DOM checks remain shared #99/#47. Do not claim full WCAG compliance from homepage Lighthouse.

## 4. Contract and state transitions

Source of truth: [OpenAPI](../openapi.yaml), [API contract](../api-contract.md), [Booking UI](../booking-payment-ui.md), [Cancellation](../c10-booking-cancellation.md), [History](../c08-booking-history.md), [Database](../database.md), [D12 integration](../d11-d12-final-integration.md). B11 OpenAPI inventory 75 REST routes, share HTML route, drift 0; exact C09 CI required. No new routes, schema, grants or state enum.

| Operation | Invariant |
| --- | --- |
| GET showtime seats | Read only; availability reflects current/expired holds without rewriting on GET |
| POST bookings | 201 pending, atomically held seats and server price snapshot; same idempotency key+payload reuses booking, conflict rejects |
| DELETE booking hold | Only owner JWT/Guest capability; release own pending hold according to contract |
| POST payments/process | Separate Payment service; signed Core access/result, success only after committed confirmation, failure/expiry compensate, retry uses stable key |
| Customer history/detail | Live customer ownership; no foreign data or secret fields; Payment history via signed REST |
| POST booking cancel | JWT owner or Guest verified OTP; 200 refunded/cancelled or 202 pending; 119/121 min regression; no mutation for policy rejection |
| Ticket issuance/lookup/check-in | Only confirmed paid booking, one ticket/seat; verified lookup; cinema scope, no repeat or cancelled check-in |
| Notification | Durable caller/outbox and signed REST receipt; retry/replay/restart without duplicate effect within tested protocol |

Sequence: UI -> Core hold/snapshot -> Payment simulator -> signed Core confirmation -> committed Booking/Ticket/Seat -> Notification REST -> Mailpit. Cancellation: Core locks Booking/Ticket, persists intent -> Payment-owned reservation/refund outside Core transaction -> Core finalizes Booking/Ticket/Seat -> durable notification. Indeterminate outcome stays pending; no direct Core writes to Payment-owned tables. For current code-level state machine see C07/C10 linked docs; no duplicate diagram with divergent enum.

## 5. Executable acceptance handoff to shared D10 #99

Use existing `e2e/` and restricted Compose stack on synchronized release, with synthetic role accounts, future on_sale fixture, stable correlation IDs and Mailpit. Do not add a second harness. C09-specific acceptance matrix below is the implementation checklist for shared Playwright; browser actions and API/DB verification must correspond to the same booking.

| Case ID | Actual UI / setup | Required observed assertions |
| --- | --- | --- |
| C09-E03 | Login Customer; seat selection, optional combo, checkout and successful simulator payment | 201 hold, server snapshot, committed success, sold seat, one valid QR per seat; actual recipient email; history/detail after reload, foreign lookup denial |
| C09-E04 | Guest new context, hold and pay, receive email, verify lookup OTP | Guest stays unauthenticated, correct reference and QR; wrong lookup/OTP denied; no duplicate effects on retry |
| C09-E05 | Staff assigned cinema check-in after paid booking; separate eligible booking for cancel | Check-in valid once, duplicate/foreign/cancelled rejected; reports consistent; never cancel used ticket |
| C09-E06 | Separate Customer and Guest bookings for eligible cancellation, Guest OTP; replay cancellation | 200/202 per contract, final full refund and one durable refund, ticket cancelled, seat available, actual cancellation email; 119-min/used/foreign denial; pending not rendered as success |
| C09-E07 | Simulator fail, expired hold/reload, lost-response retry where supported | No valid ticket on failure, seats released, pending/retry coherent; PG race/fault injection reused for concurrency and lost callbacks rather than fake browser success |
| C09-E08 | Responsive seat/checkout/payment/result/Guest cancellation and detail at 360/768/1280 | Actual route/data, keyboard/focus, labels/contrast, correct fixture VND and Asia/Ho_Chi_Minh values, loading/error/success states; record sampled vs manual checks |

Record test ID, exact release SHA, browser/viewport, Compose identities, expected vs observed network/DOM, persisted effect and sanitized report link. No secrets, OTP, guest capability, QR credentials or real customer data in Git. Shared #99 currently foundation only; all C09-E03..08 final results **NOT VERIFIED**. B11 browser artifact cannot replace these results. #32 and #120 use the same final report; no requirement to close them before #99 starts.

## 6. Gate status and merge decision

| #32 gate | Status on update |
| --- | --- |
| 1 C10 #143 merge | PASS (accepted implementation scope) |
| 2 Seat/hold/expiry/concurrency | PASS previous C09, combined CI pending |
| 3 Checkout/Payment/Ticket | PASS previous C09, combined CI pending |
| 4 Cancellation/refund/recovery/restricted/Notification | PASS previous C09; new strengthened linkage and combined CI pending |
| 5 Unit/API/RTL and coverage | B11 integrated; verified B11 report, combined CI pending |
| 6 Seat benchmark/query/index | B11 integrated; verified B11 and historical restricted QA, combined CI pending |
| 7 Responsive/actual Playwright | PARTIAL B11 browser; final shared #99 NOT VERIFIED |
| 8 Contract/CI/review | Pending combined CI and independent A/B approval; main A07 race addressed test-only, new CI required |

No new production defect established from existing evidence beyond test expectation race. PR #176 can be approved after exact required CI and independent A/B review (including A07 correction). Do not auto-close #32/#120 on merge. Final mandatory browser/Compose gate remains #99; attach its real results and only then complete issue acceptance. D10 cloud is separate release gate, not a prerequisite to merge C09.

## 7. Historical Role C progress (preserved verbatim)

# C-09: tiến độ nghiệm thu

Issue: [#32](https://github.com/trnt-pyu/Cinema-Booking-System/issues/32).
Đây là cập nhật tiến độ, không phải nghiệm thu cuối.

## Kiểm tra ban đầu

- Candidate được chạy: `5e7b61e8b60fe6c82032c3131b33addb57758523`;
  macOS, Node.js v24.7.0. Đây không phải SHA của PR hiện tại.
- Tại `backend/`, `npm run test`: **FAIL**, 71/72 test files và
  1163/1164 tests pass. Test D-09 còn lại lỗi bind `127.0.0.2`
  (`EADDRNOTAVAIL`). Không coi kết quả này là CI pass.
- Tại `backend/`, `npm run test:coverage:services-api`: **FAIL** với cùng
  lỗi; không có báo cáo coverage để xác nhận ngưỡng.
- PostgreSQL integration và restricted profile không được chạy local trong
  lần kiểm tra này; xem evidence CI bên dưới.

## Evidence CI của candidate PR

PR #175 tại HEAD `cbfdc1823c188a84c25ae7d2cff80ea3db667d62` có
19/19 checks hoàn tất thành công. Log restricted Compose ghi checkout merge
candidate `99a16f77c7c4d63ed4bb4987f218f7782b4e206e` (HEAD trên với base
`5e7b61e8b60fe6c82032c3131b33addb57758523`). Đây là evidence của candidate
đó, không tự động áp dụng cho commit tiếp theo.

- [PostgreSQL integration](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175858/job/151400619193):
  `npm run test:integration` PASS 179/179, 0 fail, 0 skip. Các assertion
  trong log gồm C-03 availability; C-04 cạnh tranh, rollback và ghế đôi;
  C-05 Guest/Customer và price snapshot; C-06 payment/idempotency;
  C-08 ownership/scope; C-10 cancellation/refund và check-in race.
- [Restricted Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175803/job/151400618831):
  `node backend/scripts/d12-restricted-compose-qa.mjs` PASS; log ghi nhận
  C-08 history qua REST, C-10 refund, Ticket/Notification, drain/restart và
  recovery. Kết quả này không thay thế toàn bộ restricted C06/C08/C10 matrix.
- [D13 contract/coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175730/job/151400618618):
  job PASS và tạo
  [artifact coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175730/artifacts/16717914038).
  Chưa xác nhận denominator, chỉ số từng file Role C và ngưỡng final của
  báo cáo services/API; không suy ra gate coverage đã đạt từ job PASS.
- [Backend CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175858/job/151400618836)
  PASS trên Linux, khác với lỗi bind trong lần chạy macOS local nêu trên.

Các check CI không chứng minh năm luồng Playwright cuối hoặc hoàn thành toàn
bộ acceptance criteria. Playwright Compose và đối chiếu evidence B11 trên
candidate tích hợp cuối vẫn **NOT VERIFIED**.

## Công việc còn lại

- Đối chiếu assertions và chạy lại regression Booking/Payment/Refund trên
  candidate tích hợp cuối, bao gồm restricted C06/C08/C10 đầy đủ.
- Role B phụ trách mở rộng test, coverage, benchmark và tối ưu theo #159;
  Role C đối chiếu assertions và sử dụng evidence tương ứng với candidate;
  #165 đang mở, số liệu trên candidate khác không phải nghiệm thu cuối.
- Review tương thích dataset do B12 #168 phụ trách; phối hợp Role D dùng
  Playwright harness chung #99 cho Customer/Guest checkout, cancellation và
  failure flows. Không coi evidence lịch sử là nghiệm thu cuối.
- Đối chiếu API contract và tổng hợp evidence thật, SHA, môi trường, lệnh,
  kết quả, blocker và review trước khi hoàn tất #32.

Giữ #32 mở: các gate kỹ thuật chưa được xác nhận trên candidate cuối.
