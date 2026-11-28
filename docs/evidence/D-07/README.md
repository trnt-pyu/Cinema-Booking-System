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

- [ ] Record tested commit and CI run link.
- [ ] D-07 API cancellation intent regression and concurrent race.
- [ ] Cookie login/refresh/logout + scoped API and actual Staff check-in regression.
- [ ] Browser cookie E2E, with no token/cookie values in evidence.
- [ ] A-07 assignment-management E2E and full Cancellation/Payment E2E (pending dependencies).
- [ ] D-06 #85 merged into main and its updated PostgreSQL regression passed on the integrated D-07 branch.
