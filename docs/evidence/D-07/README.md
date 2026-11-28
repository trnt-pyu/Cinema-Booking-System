# D-07 QA evidence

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
