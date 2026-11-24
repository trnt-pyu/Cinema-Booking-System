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

- [ ] Record new commit and GitHub Actions run URL.
- [ ] Showtime status regression and pagination/sidebar regression PASS.
- [ ] Physical camera QR scan on supported device.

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
- [ ] Automated sidebar RBAC (Admin/Staff/Manager) and refresh/pagination regression: record actual test output/CI before marking PASS.
- [ ] PostgreSQL showtime eligibility regression (`draft`, `cancelled`, `on_sale`, `started`, `completed`): record actual test output/CI before marking PASS.
- [ ] Manual Admin QA: not performed (no Admin QA account available); automated regression can verify sidebar behavior separately.
- [ ] Physical camera QR scanning (including inverted QR): pending supported device / Role B review.

The before/after images show the same selection in the final view, but do not prove absence of transient unmounts, page-2 preservation or behavior of the `Làm mới` button. Those require the relevant regression test or a separate observed manual run. The camera screenshot does not identify the underlying browser error type or prove a fresh manual submission after camera failure. No physical QR scan is claimed.

Do not commit raw credentials, valid QR images, ticket codes or DB connection strings. Historical screenshots are not evidence of tests on the follow-up commit.
