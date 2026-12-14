# C-09 — Business regression and acceptance evidence

Issue [#32](https://github.com/trnt-pyu/Cinema-Booking-System/issues/32) · Superseded Role C PR [#175](https://github.com/trnt-pyu/Cinema-Booking-System/pull/175).

## 1. Takeover and scope (2026-12-14)

C09 continuation on main `7a00a8e4387ecebaf8bea8990e31d0eccc01e769` after B12 #173, D13 #172 and #174. Preserve the original Role C commits and evidence below; do not redesign the C10 ownership contract. The takeover adds C09 documentation and targeted PG regressions for C04 hold expiry and the C10 cancellation cutoff; the replacement PR is owned by Role D. No production code, schema, grants, API contract or Role A/B/D shared files changed. Do not close #32 or #120 merely because CI is green.

## 2. Verified post-merge baseline (not the new PR HEAD)

[Main checks](https://github.com/trnt-pyu/Cinema-Booking-System/commit/7a00a8e4387ecebaf8bea8990e31d0eccc01e769/checks): 18/18 SUCCESS (push event, three CodeQL analyses; not the 19-check PR event).
- [CI run](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671379): backend 1201/1201 Vitest, 74 files, native D11 26/26, service-token 53/53; frontend 481/481, 43 files; PG `npm run test:integration` 183/183 plus two additional 1/1 suites, no failures/skips.
- [Role isolation](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671362/job/151529807852): separate non-superuser migrator, restricted Core/Payment logins, distinct Notification role, 10s statement timeout, negative SQL 42501, C06 25/25, C08 1/1, C10 signed Payment 3/3 (0 fail/skip). The legacy C10 direct-lock denial is an expected negative boundary check, not evidence of a successful legacy cancellation. Actual restricted cutover regression is below.
- [Restricted Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671362/job/151529807402): actual restricted container C08 REST before/after refund; C10 signed refund, joint Ticket/Notification drain, durable recovery/restart, replay and credential separation PASS.
- [D13 default Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671564/job/151529807404): mounted public catalog compression positive/negative/DTO parity, real registration/OTP/Mailpit, migration/seed/credential/restart PASS.
- [D13 contract/coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671564/job/151529806863) and [artifact](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671564/artifacts/16734239881). OpenAPI job passed; coverage measured below. No local run claimed.

## 2a. Superseded PR #175 verification

HEAD `61887fbacbd461276a5dc77c6ca93622eb9cde7f`, CI checkout `66b81bbfc8cec1689c5071aaabbb260577a1f347` on main `7a00a8e4387ecebaf8bea8990e31d0eccc01e769`: [19/19 checks SUCCESS](https://github.com/trnt-pyu/Cinema-Booking-System/commit/61887fbacbd461276a5dc77c6ca93622eb9cde7f/checks), including CodeQL. [PG CI job 151578879060](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49268066215/job/151578879060) explicitly reports `ok 2 - C09: multi-seat hold is bounded to ten minutes and replay does not renew expiry`, 184/184 PG + 1/1 + 1/1 supplemental, zero failed/skipped. This verifies the inherited TTL regression, not the newly added cutoff case. Both changes remain in a single replacement C09 PR. Keep B11 and D10 on their own branches; B11 `a4eb1f9` introduced its live-browser job, not a substitute for shared real Compose Playwright. Use final candidate evidence after integration.

## 3. Business assertion matrix

Paths below are under `backend/tests/integration/`; verified against main source and PG log [job 151529807754](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49253671379/job/151529807754). Line numbers refer to baseline, not future refactors. PASS means baseline CI only.

| Gate | Exact test suite / key assertion | Baseline result |
| --- | --- | --- |
| C03 availability | `booking.seats-check.mjs` L16–98: real state, expired hold read does not mutate, unknown showtime 404; PG subtest 52 | PASS |
| C04 atomic hold | `booking.hold-check.mjs` L154–217: competing same seat 201/409, one held row; multi-seat rollback on sold seat; reciprocal couple pair; PG 51 | PASS |
| C04 expiry/release/replay | same file L339–357, L363–462, L491–554, L848–902: expired hold rebooking, owner capability, replay conflict and no cross-owner release | PASS |
| C04 10-minute policy | `C09: multi-seat hold is bounded to ten minutes and replay does not renew expiry`: DB-clock bracket, persisted expiry, 2 seat rows, same booking on retry; no sleep | PASS on `61887fb`; replacement candidate CI required |
| C05 checkout/snapshot | `booking.creation-check.mjs` L225–433: Guest/Customer validation, server price/combos, exact 183000 VND persisted snapshot, invalid product/price, changed payload 409; PG 49 | PASS |
| C06 payment result | `payment.confirmation-check.mjs` L198–345: amount binding, signed callback, invalid HMAC, duplicate/conflicting event, expiry/failure, atomic Ticket issuance; PG 58 | PASS |
| C06 Payment Simulator | `payment.process-check.mjs` L323–551, L874–978: success/failure, expired hold compensation, lost callback and recovery, concurrent same/different keys, one Payment and Ticket; PG 59; restricted suite 25/25 | PASS |
| C08 history/IDOR | `booking.history-check.mjs` L390–493: foreign Customer 404, Manager scope 403, no idempotency secret in DTO; PG 50, restricted C08 1/1 + Compose REST | PASS |
| C10 policy & consistency | `booking.cancellation-check.mjs` L586–656: repeat cancel once, refunded Payment, cancelled Booking/Ticket, available seat, intent completed; foreign owner/close showtime/used Ticket rejected without refund | PASS |
| C10 cutoff boundary | Additional regression within Payment-owned signed cancellation suite: 119 minutes rejects with no mutation or reservation/refund; 121 minutes succeeds with authoritative full amount, cancelled Ticket, released seats and idempotent replay; DB clock, no sleep | NEW — candidate CI required |
| C10 ownership & retry | same file L169–432, L658–724, L755–909: signed Payment-owned reservation/refund, Guest OTP consumption/recovery, lost response reuses refund, pending/definitive failure and recovery fairness; PG 47 + restricted 3/3 | PASS |
| C10 concurrency & notification | same file L910–1180: durable notification retries/quarantine, shutdown and cancellation/check-in serialize; restricted Compose real Ticket/Notification drain/restart | PASS |
| D05/D07 Ticket integrity | `ticket.issuance-check.mjs` L117–208 and `ticket.checkin-check.mjs` L73–137, L203–258: one ticket per booking seat, rollback, concurrent check-in, scope and cancellation race; PG 66 and D07 suite | PASS |
| B12 compatibility | `b12.seed-acceptance-check.mjs` (4 PG subtests 43–46): 24 quality movies, future showtimes, three price tiers, full inventory, real Core/Payment, retry/fallback, exact revenue/occupancy, fail-closed lost checkpoint, 3 check-ins with Mailpit API stand-in | PASS; actual B12 runner with real Mailpit not verified |
| UI / RTL | `frontend/src/features/booking/{SeatMap,ShowtimeSeatMapPage,booking.ui}.test.jsx`, `account/BookingPages.test.jsx`, `tickets/TicketDetailPage.test.jsx`; full frontend suite 481/481 | PASS component scope only |
| Browser | shared #99 Customer/Guest checkout, Flow 5 booking/ticket/check-in, failure/expiry/refund and responsive/keyboard | NOT VERIFIED on integrated candidate |

No test/production assertion weakened. Hold TTL 600 seconds and cancellation window 120 minutes are existing business policy, not new spec thresholds. Existing source uses database clock and compares cancellation start minus now against 120 minutes; do not change policy.

## 4. Coverage and performance handoff (B11 #165)

Command `npm run test:coverage:services-api` includes `src/*app.js`, module service/controller/routes and Notification module. Does not include PG/native coverage or count E2E as Vitest.

| Candidate | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Main services/API `7a00a8e` | 52.99% | 39.57% | 60.28% | 54.91% |
| Booking module | 32.90% | 26.37% | 45.04% | 33.51% |
| Payment module | 21.24% | 12.82% | 32.25% | 22.77% |
| Ticket module | 27.72% | 17.80% | 46.37% | 28.24% |
| B11 separate PR `04f5f64` / test merge `6fff565` services/API | 75.40% | 64.55% | 84.11% | 76.46% |

Main statements/lines are below 60%; B11 passes on its own candidate, not C09 final. [B11 CI](https://github.com/trnt-pyu/Cinema-Booking-System/commit/04f5f647686790e6f3ec1dc2c130a2b6d525ce98/checks) (coverage job 151549095069). B11 owns expansion, including cancellation/refund/Payment coverage; C09 validates business assertions, not duplicate test suites. B11's unit map/75-operation map and UI evidence must be reconciled after integration.

Historical [Role D restricted QA](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49138920231/artifacts/16686568179), candidate `928e881`: 150 films, 300 showtimes, 14,400 seat states, 300 bookings; 3 warmups, 20 samples; actual signed Payment REST, seat p95 6.28 ms, max list p95 10.86 ms; migrator clean/upgrade/rollback/reapply 5 indexes and unchanged ACL/data. B11 candidate `04f5f64` CI isolated DB: 25 films/5 cinemas/9 rooms/454 seats/105 showtimes/5968 states/1 booking, seat p95 2.81 ms, max list p95 6.47 ms; EXPLAIN/pg_indexes and compression pass. These are separate candidate results; final timing/query/coverage confirmation requires B11 integration. No cloud benchmark or destructive operation.

## 5. Shared acceptance handoff (not a second E2E harness)

Use existing #99 on final integrated candidate. Capture sanitized Playwright reports/screenshots, exact SHA, Compose identities and Mailpit results. C09 business acceptance cases to share:
- Flow 3: Customer sign-in, select future B12 showtime/seat, combo snapshot, successful payment and confirmed Ticket; refresh/history and unauthorized lookup denial.
- Flow 4: Guest hold and checkout, failure/expiry release, successful ticket email lookup with real Mailpit; no duplicate payment/ticket on retry.
- Flow 5: Staff cinema-scope check-in, duplicate/foreign/invalid ticket denial; cancellation of eligible booking, refund once, Ticket cancelled and seat released, Mailpit cancellation notice. Keep independent bookings for check-in and cancellation; do not cancel used ticket.
- UI: 360/768/1280, keyboard/focus/contrast, loading/error/success, expiry/reload, VND and Vietnam time. B11 owns UI optimization and live evidence; reuse exact candidate evidence.
- Keep C10 #120 open until its final UI/E2E gate is satisfied; actual signed restricted path already verified above. Do not rerun legacy direct Payment access as positive acceptance.

## 6. Current checklist status

| #32 gate | Status |
| --- | --- |
| C10 #143 implementation merged | PASS (historical accepted scope) |
| Seat/hold/couple/expiry/concurrency | Baseline and C09 TTL regression PASS; replacement candidate pending |
| Checkout/Payment/Ticket | Baseline PASS; final candidate pending |
| Cancellation/refund/restricted/Notification | Baseline PASS; new cutoff regression and final candidate pending |
| Unit/API/component/coverage | PARTIAL — B11 final integration pending |
| Seat latency/query/index | PARTIAL — B11 and historical QA evidence above; final integration pending |
| Actual browser/UI | NOT VERIFIED — #99/#165 |
| Exact final CI/contract/review | PENDING — new C09 candidate and independent A/B review |

Do not tick final acceptance or close #32 before these gates are fulfilled. If only shared E2E evidence remains, C09 implementation PR may be reviewed/merged without waiting for #99 closure; Issue closure follows the actual shared result, not an invented PASS.

---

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
