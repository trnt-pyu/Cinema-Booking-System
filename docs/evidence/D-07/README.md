# D-07 QA evidence — latest review follow-up

## Current candidate — 29/11/2026

- PR #88 / Issue #39; local pre-merge HEAD `d09a717708f046c8dd85f3a2147f16bd1a61b20a`.
- Integrated main `d5d6a6c3496ededb7aafde01a6cc9765f5145f3b`.
- Tested Git tree (before evidence-only documentation changes): `dca20892f1d23a7a4ee7052379368cf4f441288b`.
- Local QA: Windows, Chrome, isolated `cinema_test` and `cinema_d07_qa`; browser `127.0.0.1:5578`, Mailpit `127.0.0.1:5587`.
- Final integrated regression **15/15 command groups PASS**; Backend **170/170**, Frontend **131/131**, full PostgreSQL **32/32**, D-07 **17/17**, D-05 **7/7**, D-06 **1/1**, Role B targeted **25/25** (includes QrScanner **6/6**), Role C parser **7/7**. Targeted suites overlap full suites; counts must not be summed.
- OpenAPI targeted validation PASS; fresh Compose migrations 10/10 and five HTTP 200 endpoints after retry. Seed retry preserved cinema/seat counts only.
- Candidate is local; CI and reviewer approval on the next pushed commit are pending. Historical CI and browser records below do not certify this candidate.

[Structured summary and screenshot provenance](review-2026-11-29/results.json) (manually transcribed from supplied screenshots, not raw test runner output).

### Review finding traceability

| Reviewer | Finding / verification | Current evidence |
| --- | --- | --- |
| Role A / B | Fixed Ticket UUID manual credential and credential lifecycle: old manual and QR rejected, new manual accepted; OTP/email and used/cancelled behavior | [D-07 integration](review-2026-11-29/05-d07-integration.png), [OTP](review-2026-11-29/21-otp-ticket-detail.png), [old manual](review-2026-11-29/22-old-manual-rejected.png), [old QR](review-2026-11-29/23-old-qr-rejected.png), [email](review-2026-11-29/24-rotated-ticket-email.png), [new manual](review-2026-11-29/25-new-manual-success.png), [audit](review-2026-11-29/33-final-audit.png) |
| Role B | Selection / rows / pagination retention on transient refresh errors; retry recovery; authorization failure clears stale data | [Targeted tests](review-2026-11-29/07-role-b-targeted.png), [offline](review-2026-11-29/19-offline-retention.png), [recovery](review-2026-11-29/20-refresh-recovery.png). Browser offline screenshot does not show all rows. |
| Role B | Shared AuthProvider, 401 handling without POST replay, Sidebar RBAC, camera lifecycle and inversion logic | [Targeted tests](review-2026-11-29/07-role-b-targeted.png), [refresh](review-2026-11-29/29-automatic-refresh.png), [manager](review-2026-11-29/31-manager.png), [route denied](review-2026-11-29/32-route-denied.png). Physical camera re-verification pending. |
| Role B | OpenAPI 500 ErrorResponse, required showtime fields, standard D-07 error codes | [Contract validation](review-2026-11-29/10-openapi-contract.png). Documentation wording / shared primitive changes also require source review. |
| Role C | Malformed/oversized JSON, safe error logging, pre-parser no-store | [Parser security regression](review-2026-11-29/03-parser-security.png), 7/7. |
| Role C | Cancellation intent guard, refund states and concurrent check-in | [D-07 integration](review-2026-11-29/05-d07-integration.png), [full PostgreSQL](review-2026-11-29/06-full-postgres-integration.png). Not a full refund-provider E2E. |

### Current screenshot index

Opaque masks cover ticket credentials, QR images, booking references and selected email identifiers; no test result or HTTP status is altered. Synthetic QA account labels and fixture tags may remain. Original filenames and checksums of included evidence are recorded in `results.json`.

| Evidence | Observed result |
| --- | --- |
| [01-backend-unit.png](review-2026-11-29/01-backend-unit.png) | Backend 170/170, 18 test files |
| [02-coverage-excerpt.png](review-2026-11-29/02-coverage-excerpt.png) | Coverage command completed; excerpt only, aggregate row not captured |
| [03-parser-security.png](review-2026-11-29/03-parser-security.png) | Migration up-to-date and Role C parser security 7/7 |
| [04-d05-d06-integration.png](review-2026-11-29/04-d05-d06-integration.png) | D-05 7/7 and D-06 1/1 |
| [05-d07-integration.png](review-2026-11-29/05-d07-integration.png) | D-07 PostgreSQL 17/17: RBAC, credential rotation, cancellation and races |
| [06-full-postgres-integration.png](review-2026-11-29/06-full-postgres-integration.png) | Full PostgreSQL suite 32/32 |
| [07-role-b-targeted.png](review-2026-11-29/07-role-b-targeted.png) | Role B 25/25, including QrScanner 6/6 and retention tests |
| [08-frontend-unit.png](review-2026-11-29/08-frontend-unit.png) | Frontend 131/131, 22 test files |
| [09-final-build-regression.png](review-2026-11-29/09-final-build-regression.png) | Production build and 15/15 groups, tested tree |
| [10-openapi-contract.png](review-2026-11-29/10-openapi-contract.png) | Targeted OpenAPI and API contract checks, exit 0 |
| [11-compose-endpoints.png](review-2026-11-29/11-compose-endpoints.png) | Five HTTP 200 endpoints after retry; database connected |
| [12-compose-migrations-seed.png](review-2026-11-29/12-compose-migrations-seed.png) | Fresh 10 migrations and seed counts unchanged (1 cinema, 6 seats) |
| [13-staff-audience.png](review-2026-11-29/13-staff-audience.png) | Staff access, login/profile/showtime/attendee 200; five seats |
| [14-manual-success.png](review-2026-11-29/14-manual-success.png) | A1 manual check-in 200 and used status |
| [15-duplicate-rejected.png](review-2026-11-29/15-duplicate-rejected.png) | Duplicate A1 HTTP 409; UI rejection |
| [16-cancelled-rejected.png](review-2026-11-29/16-cancelled-rejected.png) | Cancelled ticket HTTP 409; UI rejection |
| [17-cinema-scope-denied.png](review-2026-11-29/17-cinema-scope-denied.png) | Foreign cinema HTTP 403; UI rejection |
| [18-uuid-rejected.png](review-2026-11-29/18-uuid-rejected.png) | UUID rejected in UI; no additional check-in POST visible |
| [19-offline-retention.png](review-2026-11-29/19-offline-retention.png) | Offline refresh fails; selected showtime retained; full table off-screen |
| [20-refresh-recovery.png](review-2026-11-29/20-refresh-recovery.png) | Online retry returns 200 and five rows visible |
| [21-otp-ticket-detail.png](review-2026-11-29/21-otp-ticket-detail.png) | OTP request 202, verify 200; A2 valid credential present; A1 used and A3 cancelled |
| [22-old-manual-rejected.png](review-2026-11-29/22-old-manual-rejected.png) | Old manual credential rejected with 404; A2 remains unused |
| [23-old-qr-rejected.png](review-2026-11-29/23-old-qr-rejected.png) | Old QR credential entered as text rejected with 404; not camera QA |
| [24-rotated-ticket-email.png](review-2026-11-29/24-rotated-ticket-email.png) | Mailpit shows rotated manual code and QR for A2, no new QR for A1/A3 |
| [25-new-manual-success.png](review-2026-11-29/25-new-manual-success.png) | New A2 manual credential accepted 200; used timestamp |
| [26-mobile.png](review-2026-11-29/26-mobile.png) | Mobile layout visible; lower table not captured |
| [27-tablet.png](review-2026-11-29/27-tablet.png) | Tablet layout visible; table partly captured |
| [28-desktop.png](review-2026-11-29/28-desktop.png) | Desktop layout visible; table partly captured |
| [29-automatic-refresh.png](review-2026-11-29/29-automatic-refresh.png) | Seven refresh responses 200 in Staff session; no subsequent check-in observed |
| [30-logout.png](review-2026-11-29/30-logout.png) | Logout 200 and /login screen |
| [31-manager.png](review-2026-11-29/31-manager.png) | Manager role, check-in page and scoped API 200 |
| [32-route-denied.png](review-2026-11-29/32-route-denied.png) | Unauthorized route rejection; image does not independently identify the role |
| [33-final-audit.png](review-2026-11-29/33-final-audit.png) | A1/A2 used with one audit each; A3 cancelled, A4/A5 valid with zero audits |

### Verification boundaries / reviewer handoff

- Physical camera: QrScanner automated tests 6/6 pass. No physical camera or permission-denial run on this candidate because the device is unavailable. Ask Role B to re-check normal/inverted QR, permission denial/manual fallback and camera stop/cleanup. [Historical independent Role B camera report](https://github.com/trnt-pyu/Cinema-Booking-System/pull/88#issuecomment-7131813391) reported 6/6; exact commit and inverted QR coverage unconfirmed.
- Browser: automatic refresh HTTP 200 and independent check-in success observed. Combined browser check-in after refresh not separately run on this candidate; PostgreSQL integration covers login → refresh → check-in → logout. Prior browser flow retained below as historical. Logout screenshot shows `/login`, not an independent direct navigation after logout.
- Browser denial screenshot does not independently establish both Admin and Customer identities; targeted tests cover Admin sidebar/route rejection and integration covers Customer denial. Responsive screenshots show visible layouts, not all dropdown/table interactions. Keyboard checks reported successful by tester. Offline full-table retention and page preservation covered by targeted tests rather than complete browser screenshots.
- Coverage command passed; the screenshot is a partial table and cannot establish overall coverage percentage. Several ticket services have low unit coverage; integration results are separate.
- A-07 assignment-management E2E, full Cancellation/Payment endpoint E2E and refund-provider E2E remain pending. New GitHub Actions checks and final reviewer sign-off remain pending.

## Historical records (superseded for current test counts)

The following original index is preserved for traceability. All statements, links and checkboxes below concern earlier runs, not the 29/11 candidate. No historical CI or physical camera claim is carried forward as a current PASS.

### Original evidence index

Historical evidence (before Role B follow-up):

| Files | Scope |
| --- | --- |
| `01-backend-tests.png`, `02-frontend-tests-build-output.png`, `02b-frontend-build-pass.png` | Automated tests/build |
| `05-cinema-scope-denied.png`, `09-cancelled-ticket.png`, `10-invalid-code-format.png` | Rejection cases |
| `06a-camera-unavailable-manual-fallback.png` | Manual fallback only |
| `07a-responsive-mobile.png`, `07b-responsive-tablet.png`, `07c-responsive-desktop.png` | Responsive QA |
| `08a-d07-postgresql-integration.png`, `08b-full-postgresql-integration.png`, `08c-d06-regression.png` | Historical integration results |
| `11-staff-profile.png`, `12-staff-checkin-page.png` | Auth UI and Staff access |
| `13-checkin-success.png`, `14-duplicate-checkin.png`, `03-duplicate-checkin-and-used-seat.png` | Check-in and duplicate denial |
| `04-logout-login-page.png`, `15-access-denied-checkin.png` | Login screen and access denial |

Role B follow-up (PR #88 review on `90d06f1`):

- [x] Historical Role B follow-up: commit `c9fbc2c` had all six technical CI checks PASS. [Commit](https://github.com/trnt-pyu/Cinema-Booking-System/commit/c9fbc2cd9922f5a18728bb1a03d1997fdd6a6f5a). Integrated main commit must be recorded separately.
- [x] Historical Role B follow-up: PostgreSQL and frontend CI PASS on `c9fbc2c`.
- [x] Physical camera QR scan on supported device — Role B reported PASS; exact tested commit not confirmed.

## Role B follow-up — Manual browser QA (24/11/2026)

Environment: isolated local D-07 QA, `/admin/checkin` on localhost:5575, Staff account, synthetic showtime `D07 QA 1fcc3ac1`. These screenshots document the post-review browser observations; the exact tested commit and automated test results must be recorded separately after verification.

| Evidence | Observed result |
| --- | --- |
| [16-showtime-before-checkin.png](16-showtime-before-checkin.png) | Staff can access Check-in; selector shows `Đang mở bán` (`on_sale`); A1 is `Chưa soát`. |
| [17-showtime-checkin-success.png](17-showtime-checkin-success.png) | `Soát vé thành công` for A1 at 19:37 on 24/11/2026; A1 becomes `Đã soát` with timestamp; the same showtime is selected in the final view. |
| [18-camera-unavailable-fallback.png](18-camera-unavailable-fallback.png) | Camera-open error is displayed; the manual-code field remains available and the previous successful check-in result remains visible. |

### Verification boundaries

- [x] Staff Check-in page and `on_sale` label visible.
- [x] Manual check-in success and audience status update for A1.
- [x] Camera-open failure handled in UI; manual-code input remains available.
- [x] Automated sidebar RBAC and refresh/pagination regression: frontend CI PASS on `c9fbc2c` (historical).
- [x] PostgreSQL showtime eligibility regression: PostgreSQL CI PASS on `c9fbc2c` (historical).
- [ ] Manual Admin QA: not performed (no Admin QA account available); automated regression can verify sidebar behavior separately.
- [x] Physical camera QR scanning — Role B reported 6/6 PASS. Inverted QR and the exact tested commit remain unconfirmed.

The before/after images show the same selection in the final view, but do not prove absence of transient unmounts, page-2 preservation or behavior of the `Làm mới` button. Those require the relevant regression test or a separate observed manual run. The camera screenshot does not identify the underlying browser error type or prove a fresh manual submission after camera failure. The Role D screenshots do not demonstrate a physical QR scan. Separate reviewer evidence is linked below.

Do not commit raw credentials, valid QR images, ticket codes or DB connection strings. Historical screenshots are not evidence of tests on the follow-up commit.

## Independent physical camera QA

[Role B report and two attached screenshots](https://github.com/trnt-pyu/Cinema-Booking-System/pull/88#issuecomment-7131813391) — 24/11/2026, Chrome/Edge, localhost:5173/admin/checkin, isolated cinema_d07_qa. Six reported checks passed: permission/open, decode/input, automatic stop, A4 check-in, duplicate denial, screenshots. Exact tested commit and inverted QR coverage not confirmed. No raw QR or credentials copied into this repository.

## Integrated main regression

- [x] Record tested source commit: `edf74b980c9fa4ec92be53b79101701a845ace30`.
- [ ] Record final GitHub Actions run link after push.
- [x] D-07 API cancellation intent regression and concurrent race.
- [x] Cookie login/refresh/logout + scoped API and actual Staff check-in regression.
- [x] Browser cookie E2E, with no token/cookie values in evidence.
- [ ] A-07 assignment-management E2E and full Cancellation/Payment E2E (pending dependencies).
- [x] D-06 #85 merged into main and its updated PostgreSQL regression passed on the integrated D-07 branch.

## Integrated verification — `edf74b9`

- Tested source commit: `edf74b980c9fa4ec92be53b79101701a845ace30`
- Tested Git tree: `a08210f0e3eb381a5af023ef95603fcb126dd938`
- Integrated main: `b99d852d8dce434fab8f7eebef0a60c1ec8a14ad` (includes D-06 #85, Auth Cookie #89, Cancellation Intent #90, SMTP/Dialog #79, B-08 #81 and SeatMap #92).
- Local automated report timestamp (UTC): 2026-11-28T03:24:02.8141213Z
- Browser QA: 28/11/2026, Chrome, localhost:5576, synthetic QA data.
- CI on the pushed commit: pending verification.

### Automated regression — 11/11 command groups PASS

[Machine-readable local report](22-integrated-regression.json)

| Local check | Result |
| --- | --- |
| Compose config | PASS |
| Backend lint | PASS |
| Backend unit tests | PASS |
| Frontend lint | PASS |
| Frontend unit tests | PASS |
| Frontend build | PASS |
| PostgreSQL migrations | PASS |
| Cancellation intent helper | PASS |
| D-07 PostgreSQL integration | PASS |
| Full PostgreSQL integration | PASS |
| D-06 PostgreSQL regression | PASS |

These are command groups, not individual test case counts. The D-07 suite covers the real check-in API, durable intent blocking and check-in/intent-creation concurrency; D-06 lookup and QR rotation remain independent. Cookie attributes, rotation, refresh revocation and scoped access are covered by automated integration.

### Browser QA evidence

| Evidence | Observed result |
| --- | --- |
| [19a-cookie-auth-staff-profile.png](19a-cookie-auth-staff-profile.png) | Staff login and profile: login 200, me 200; verified staff role. |
| [19b-cookie-auth-checkin.png](19b-cookie-auth-checkin.png) | Manual A1 check-in at 10:33 (28/11/2026); check-in and attendee refresh 200; A1 marked used. |
| [19c-second-ticket-checkin.png](19c-second-ticket-checkin.png) | Manual A5 check-in at 10:35; no refresh request is shown in this run. |
| [19d-initial-cookie-logout.png](19d-initial-cookie-logout.png) | Initial logout: logout 200 and login screen. |
| [20-cookie-refresh-checkin.png](20-cookie-refresh-checkin.png) | Scheduled refresh 200 followed by successful A2 check-in at 10:58 and attendees 200; staff session remains active. |
| [21-cookie-logout-after-refresh.png](21-cookie-logout-after-refresh.png) | Logout 200 after refresh and check-in; browser displays /login. |

The browser flow demonstrates login, scheduled refresh, continued check-in and logout. Screenshots do not independently show the cookie attribute table or a direct post-logout protected-route navigation. Unauthorized access and refresh-session revocation are covered by automated regression. The captured QA account email is synthetic; no raw ticket code, OTP, password, access token or cookie value is shown.

### Remaining verification

- A-07 assignment-management E2E and full Cancellation/Payment endpoint E2E remain pending; the cancellation helper/API race test is not a full refund-provider test.
- Physical QR scanning: prior Role B report 6/6 PASS; exact tested commit and inverted QR coverage remain unconfirmed. No new physical camera or manual Admin run is claimed.
- Final CI and reviewer sign-off are pending until the integrated PR is pushed and reviewed.
