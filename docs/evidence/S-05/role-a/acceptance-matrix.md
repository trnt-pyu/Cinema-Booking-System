# Ma trận nghiệm thu S-05 / #47

Đối chiếu issue #47 và các mục bắt buộc bổ sung; đây là tổng hợp, **chưa nghiệm thu toàn issue**. Mốc Role A: lượt đầu `3ba43d4` (2026-12-16), lượt mới `f90f52c` (2026-12-18). `git diff --stat 3ba43d4..f90f52c -- backend/ frontend/` không có output: hai thư mục source không đổi giữa hai mốc, không chứng minh tương đương release hoặc HEAD PR `7cadf4b`. [Chi tiết và raw logs](results.md). Các run CI dưới đây được cung cấp trong yêu cầu review; chưa đọc trực tiếp log CI trong lượt sửa tài liệu này, nên ghi là nguồn cần đối chiếu chứ không khẳng định đã chạy lại.

| Tiêu chí #47 | Owner; kết quả, phạm vi và nguồn | Trạng thái release |
| --- | --- | --- |
| Test report; ≥8 unit case/module | B: [dossier B-11, mục 2](../../B-11/README.md) liệt kê case unit thuần cho 12 module; đối chiếu đếm khai báo bên dưới. A: [coverage log](coverage-report-default.txt) 87 file/1.342 test tại `f90f52c`. | Chưa xác minh lại từng case và release SHA. |
| Mỗi endpoint chính có success/fail phù hợp | B: [bảng endpoint B-11, mục 3](../../B-11/README.md) liệt kê status, file/case cho 75 REST và share; A: [security matrix](auth-security-matrix.md), [unit log](backend-security-unit.txt), [integration log](backend-security-integration.txt). Ví dụ login 200/400/401/403/429, refresh 200/401/403, logout 200/401/403 theo bảng B-11. Danh sách assertion không tự chứng minh từng kết quả trong log. | Chưa đối chiếu log từng endpoint với release. |
| ≥2 React components RTL | A: [22 case](frontend-components.md), [log](frontend-components.txt), gồm `ProfilePage.test.jsx` và `auth.ui.test.jsx` với AuthPages/router, ở mốc đầu `3ba43d4`; simulated DOM. | Có evidence cục bộ; chưa xác minh release. |
| Coverage services/API ≥60%, không loại business code để đạt ngưỡng | A: `f90f52c`, [ngưỡng lines 76,50%](coverage-services-api-threshold.txt); [results](results.md) nêu denominator và broad coverage gồm `src/**/*.js` trừ `src/server.js`. Services/API không bao gồm middleware; kiểm tra denominator và release vẫn cần owner B. | Đạt ngưỡng lines ở phạm vi đo; chưa nghiệm thu release. |
| 5 luồng Playwright trên Docker Compose | D: [D-10](../../D-10/README.md); [run 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) được review cung cấp là 16 PASS/5 luồng trên main `8d57521`. | Chưa tự đọc log; chưa xác minh release SHA/cloud. |
| 5 vai trò; quyền Staff/Manager/Admin; booking/payment/ticket | A: [matrix bảo mật](auth-security-matrix.md), `route-authorization-matrix.test.js` và `a07.rbac-check.mjs` trong log liên kết; D/C: D-10 và [B-11 endpoint matrix](../../B-11/README.md). | Một phần; chưa chứng minh toàn bộ luồng/quyền trên release. |
| JWT, refresh rotation, IDOR; rate limit, CORS, CSRF; cookie, Helmet | A: [matrix](auth-security-matrix.md) nêu từng test và log; [auth security report](../../../security-report-auth.md), [D-09](../../../d09-security.md). Cookie Secure test mô phỏng production không chứng minh staging HTTPS. | Một phần; đối chiếu release/D-12 còn thiếu. |
| Injection/XSS, DoS, API key, HMAC/replay, Ed25519, DTO, HTTPS/no-store, secrets, ownership/correlation | A/D/C: [D-09](../../../d09-security.md), [auth report](../../../security-report-auth.md), [B-11 security](../../B-11/README.md), [D-13](../../../d13-technical-compliance.md). D-09 nêu giới hạn primitives và production. | Chưa hoàn tất đối chiếu từng dòng §3.1 với D-12; HTTPS staging chưa có – owner D; quét secrets toàn release chưa xác minh – owner D. |
| npm audit trong CI | A: `npm audit --omit=dev` tại `f90f52c`, [backend](npm-audit-backend.txt), [frontend](npm-audit-frontend.txt): 0 vulnerabilities cho production dependencies; dev bị bỏ qua. | CI audit và release chưa tự xác minh – owner D/B. |
| List API <200 ms; seat polling <100 ms | A: [latency-v2](latency-v2.txt), `f90f52c`, cinema 5,49–11,52 ms p95, 5 rạp/50 mẫu. B: [benchmark](../../B-11/README.md) và [JSON](../../B-11/b11-perf-benchmark.json), `056b376`/merge `ad3f6d9`, run 49272221676: 5 danh sách p95 tối đa 8,69 ms, seats 3,12 ms, DB cô lập; không phải restricted Payment REST. | Lịch sử và phạm vi hữu hạn; đang đo/chưa có trên release – owner B/C. |
| Index filter/sort/join, pagination, EXPLAIN ANALYZE, N+1, pool, compression, statement_timeout | B/D: [benchmark B-11](../../B-11/README.md) ghi indexes, phân trang, 6 EXPLAIN, pool 0–5, timeout 10s và gzip boundary tại `056b376`/`ad3f6d9`; [D-13](../../../d13-technical-compliance.md). | N+1 toàn bộ và đo lại release chưa xác minh – owner B/D. |
| Tổng initial assets ≤250 KB gzip; lazy routes, poster, cache/refetch | A: 109,69 kB là **một chunk** trong PR [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182), không phải tổng. B: [bundle B-11](../../B-11/README.md), 140.878 bytes gzip, 6 initial JS chunks tại mốc sau `7a2710b`; phương pháp gồm entry, modulepreload và static imports. | Tổng JS đó không chứng minh mọi initial asset hoặc release; lazy route/poster/cache chưa xác minh – owner B. |
| Lighthouse desktop ≥80, ảnh; CSR/SSR A-12 | B: [run 49825949988](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) được cung cấp là 93/93 và Lighthouse performance 100 trên `8d57521`; [B-11](../../B-11/README.md) có báo cáo/ảnh lịch sử. A: [S-07](../../S-07/lighthouse-README.md) performance 100 tại `b0d033c`. [SSR benchmark #151](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/48334196144) được issue dẫn, chưa đọc log. | Không dùng Lighthouse thay WCAG AA; chưa xác minh release. |
| Responsive 360/768/1280 customer, desktop admin; ảnh | B: [browser QA B-11](../../B-11/README.md); A: [A-16 browser](../../A-16/browser/README.md) tại `ec6c149`/`8e73174`, và [PR #179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179). | Có ảnh lịch sử; chưa đủ toàn bộ trang tại release – owner A/B. |
| WCAG AA: contrast, keyboard/focus, labels/validation, alt | B: [B-11 browser QA](../../B-11/README.md) có contrast và keyboard; A: [A-16 browser](../../A-16/browser/README.md) có keyboard/focus, [S-07](../../S-07/lighthouse-README.md) ghi lỗi contrast lịch sử. | Chưa kiểm đủ toàn bộ trang, labels và alt trên release – owner A/B. |
| Design system, loading/success/error/empty, confirmation, Intl VND/Asia_Ho_Chi_Minh, tiếng Việt có dấu | B: [B-11](../../B-11/README.md) liệt kê test design system/format; A: [A-16](../../A-16/browser/README.md) có empty/error và confirmation. | Chưa đối chiếu toàn bộ giao diện/release – owner A/B. |
| Bug nghiêm trọng, action/issue; final evidence đúng release source | [S-07](../../S-07/lighthouse-README.md) ghi lỗi contrast và PR #137; kết quả cũ không thay kiểm tra release. | Danh sách bug và action toàn release chưa xác minh – owner A/B/C/D; không đóng #47. |
| Google Docs tab 04/08/09, cloud, staging HTTPS | Không có bằng chứng trong worktree. | Chưa có – owner A/B/D phối hợp; cloud/staging owner D. |

## Đếm khai báo test theo module

Đã chạy `rg -c '\b(it|test)\s*\(' backend/tests/<file>` trên các file dưới đây: số là **số dòng có khai báo `it(`/`test(`**, không phải số test thực thi, không mở rộng `it.each`, không chứng minh mọi dòng là unit thuần. Ví dụ 8 dòng cinema không bao gồm parameterized cases. Để đối chiếu unit thuần và tên case theo module, dùng [B-11 mục 2](../../B-11/README.md), không cộng lẫn hai cách đếm. Tất cả file dưới đây nằm trong `backend/tests/`; các file có cả HTTP phải tách trước khi khẳng định đạt ≥8 unit.

| Module | File và số dòng khai báo tìm thấy | B-11 ghi unit thuần (case) |
| --- | --- | ---: |
| auth | `auth.service.test.js` 20; `auth.security.test.js` 27 | 51 |
| user | `user.unit.test.js` 16 | 8 |
| cinema | `cinema.service.test.js` 8 | 17 |
| movie | `movie.test.js` 42 | 15 |
| showtime | `showtime.test.js` 33 | 14 |
| report | `report.test.js` 20 | 10 |
| product | `product.unit.test.js` 10 | 10 |
| booking | `booking.unit.test.js` 9; `booking.cancellation.test.js` 5 | 13 |
| payment | `payment.unit.test.js` 9; `payment.core-client.test.js` 4 | 36 |
| ticket | `ticket.unit.test.js` 10; `ticket.checkin.parser.test.js` 3 | 14 |
| notification | `notification.unit.test.js` 22 | 13 |
| share | `share.unit.test.js` 8 | 8 |

B-11 giải thích các giá trị unit thuần có mở rộng parameterized và loại HTTP; đây là số dossier báo cáo, chưa tự kiểm đếm lại từng case. `price` được kiểm trong `showtime.test.js`; không có thư mục module price riêng trong `backend/src/modules/`.

D-13 [run 49825949974](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) được cung cấp là 77 operations tại `8d57521`; kết quả đó không chứng minh latency hay coverage. Tab Google Docs `04`, `08`, `09` chưa cập nhật – owner A/B/D; không giả định đã đồng bộ.
