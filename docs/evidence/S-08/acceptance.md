# S-08 · #177 · S08.2 — nghiệm thu kỹ thuật trước review

- PR [#178](https://github.com/trnt-pyu/Cinema-Booking-System/pull/178), branch `feat/S-08-final-product-remediation`, base `5a5a4f704b417345cca617b4a3349baf21c01421`.
- Candidate source đã kiểm thử: `b9070e66c08c5344aae4276e1196fdedbe65e816`; [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679820). Commit tài liệu kế tiếp chỉ thêm evidence/docs; required checks của SHA mới phải xác nhận sau push. Không dùng SHA cũ thay approval.
- Dữ liệu QA local `s08fresh20` (6173/4100) và `s08local15` (6073/4000). [Ảnh thủ công, pixel thực và giới hạn](screenshots/manual-s08.2-index.md). Source SHA trên ảnh là checkpoint, không phải chứng thực image build độc lập.
- Nguồn kết quả: [PROGRESS](PROGRESS.md), [manifest S08.2](../../../backend/db/s08-modern-catalog.json), [media](media.json), [nguồn và trailer](modern-media.json), [vận hành](operations.md), CI log và kết quả terminal/ảnh UAT của owner. Kết quả lịch sử không được gán sang SHA khác.

## R01–R10 (disposition của handoff)

| ID | Kết quả kỹ thuật và bằng chứng | Giới hạn |
| --- | --- | --- |
| R01 | PASS phạm vi đã kiểm thử: DashboardLayout/admin API, Manager hai rạp, all trên Reports/Bookings, single trên Dashboard/Showtimes/Prices, đổi assignment và ngoài scope 403 theo PROGRESS. Ảnh Manager Dashboard/Reports. | Ảnh không tự chứng minh denial hoặc cả hai assignment. |
| R02 | PASS PG và local: public discovery/seat map 404 khi archived, admin listing riêng đúng scope, draft không mở bán, lock giao dịch, lifecycle cũ/check-in/refund giữ nguyên. Ảnh Admin showtimes có archived và không mở bán. Source booking/showtime/movie repositories và tests tích hợp. | Không tuyên bố chứng minh mọi interleaving. |
| R03 | PASS public API cả hai project 4 rạp, 24 phim; fixture giữ cho lịch sử/test, không mở bán công khai. `cinema/discovery.js`, `movie.repository.js`, `seat-map.repository.js`. | Fixture quản trị không bị xóa; không phải authorization boundary. |
| R04 | PASS phạm vi course-demo: 24 phim đúng identity, 24 JPEG 500×750, preflight và HTTP/byte checks; trailer thử trong app 24/24 theo PROGRESS. Uncharted đổi thành Spider-Man: No Way Home trước kích hoạt ID, Dune T16, Coco/Encanto P. | Không xác nhận giấy phép riêng từng hãng, mọi khu vực hoặc playback trên cloud. |
| R05 | PASS fresh seed, B12/S08.1 upgrade, concurrency, idempotency, preserve edits/history, schedule refresh theo PG và QA evidence. `b12-dataset.cjs`, `s08-modern-upgrade.mjs`, `s08-modern-preflight.mjs`, `b12.seed-acceptance-check.mjs`. | Apply chỉ trên DB được phép; không thử production. |
| R06 | PASS KPI thật và đối soát +823.000 VND rồi refund về mức trước; Admin 9.291.000 VND/38 vé/29 đơn; Manager 3.963.000 VND/17 vé/14 đơn ở ảnh tương ứng. | Revenue theo ngày tạo, occupancy theo ngày chiếu; phạm vi và thời gian khác nhau không suy ra kết quả toàn bộ rạp. |
| R07 | PASS phạm vi kiểm tra: hero Dune có lịch future on_sale, grid 2/3/4, CTA trailer, focus, lịch giờ VN. HomePage/MovieCard/MovieDetailPage, B11 và ảnh. | Ảnh không tự chứng minh mọi tương tác. |
| R08 | PASS triển khai ảnh minh họa thành phần: 9 ảnh chụp cho 8 món, giữ giá/ID/mô tả. Checkout 320.000 + 149.000 + 109.000 = 578.000 VND trên desktop/mobile. | Không chứng nhận đúng số phần/hương vị/mọi thành phần phụ qua ảnh. |
| R09 | Draft, một PR, không đụng D10. | PENDING A/B independent review đúng HEAD; không approve thay reviewer. |
| R10 | PASS các gate tự động và local được ghi: B11 93/93, 22 ảnh UAT trọng tâm, QA browser/CDP, Mailpit và PG. | NOT VERIFIED: ảnh desktop/mobile cho mọi route, toàn bộ WCAG AA, thiết bị thật và cloud. |

## S08-01 đến S08-09 / A01–A07

| Acceptance | Disposition hiện tại |
| --- | --- |
| A01 · S08-01 | Customer/Guest cùng email cách ly đúng, user_id NULL cho Guest, B không đọc A; không tái hiện lỗi ownership. OTP tra cứu/hủy, failed và refunded được lưu đúng. Regression trên PG và browser profiles theo PROGRESS. |
| A01 · S08-02 | UAT cũ 823.000 VND: lúc điều tra đơn đã cancelled/refunded, không có confirmed trong khoảng ngày đó; không đủ dữ kiện tại lúc ảnh ban đầu. Tái kiểm thử đặt/hoàn tiền mới đạt, dashboard/report API thật. |
| A02 · S08-03 | B11 93/93 tại candidate, layout/redirect/keyboard probes và bộ 22 ảnh thủ công. Đã sửa hero, grid, trailer và ngày VN. NOT VERIFIED toàn bộ route screenshot theo từng viewport và WCAG AA đầy đủ; không tự chứng nhận hoàn toàn. |
| A03 · S08-04 / S08-09 | Catalogue, poster, trailer, attribution, fresh/upgrade và 44 giao dịch QA có bằng chứng. Course-demo là lựa chọn nội bộ; quyền riêng từng hãng không xác nhận. 4 customer, không đạt mục tiêu mềm 15–25; đủ trạng thái và report theo evidence. |
| A04 · S08-05 | Profile, validation, ownership, persistence và reset/login đã thử; API schema/OpenAPI và tests theo hồ sơ. |
| A04 · S08-06 | Seat pair/hold 600s/giá/idempotency qua PG và regression; ảnh checkout mới đối chiếu 578.000 VND trước hold. Không tạo giao dịch mới chỉ để chụp. |
| A04 · S08-07 | Booking history/detail, Guest OTP, QR/check-in/cancel/refund theo PG và browser evidence; lịch sử giữ sau upgrade. |
| A04 · S08-08 | Mailpit sáu nhóm, HTML/plain text, QR CID/mã tay theo PROGRESS, D11 native/integration. Không gửi OTP hoặc link reset lên Git. |
| A05 | 6/6 workflows PASS trên candidate source; các ngưỡng dưới đây đạt. Chờ required checks SHA tài liệu cuối và reviewer xác nhận. |
| A06 | Một Draft PR liên kết #177/#42/#99, evidence và hướng dẫn vận hành. PENDING independent A/B review. |
| A07 | PENDING merge commit sau approval/gates. D10 #42/#99 tiếp nhận sau S08; không sửa hoặc nghiệm thu thay D10. |

## Dữ liệu, media và lịch sử

- Fresh: 24 phim (14/7/3), 4 rạp, 8 phòng, 448 ghế, 8 sản phẩm, 104 suất (96 on_sale / 4 draft / 4 completed); 19 phim 2D, 4 IMAX, 1 3D. Lịch là mô phỏng; không bịa ngày phát hành.
- Existing QA: thêm 19, cập nhật 5 cùng identity, archive 19; rerun 0/0/0. Refresh thêm 106 suất, rerun thêm 0; không chồng lịch với đệm 15 phút. 44 booking, 44 payment, 46 ticket checksum không đổi; 21 đơn tham chiếu phim archived. Đây là kết quả Codex ghi trong PROGRESS, không phải thao tác upgrade mới của script chốt tài liệu.
- QA: 44 đơn = 29 confirmed + 8 refunded + 7 failed, 9 vé used, 4 customer. Demo runner ba tag 39 đơn, rerun reuse 13/13. Manager scope và Guest history được thử lại sau upgrade.
- Poster: 24/24 local preflight, 48/48 HTTP 200 image/jpeg qua hai frontends; bước chốt còn kiểm tra SHA-256 bytes trùng manifest. Browser decode và playback 24/24 là evidence phiên trước; ảnh trailer mới chỉ cho thấy dialog trước Play.
- QA manual: không thấy secret, OTP, QR, dữ liệu khách trong vùng ảnh. Có email tài khoản demo rút gọn và ID phim; giữ đúng repo private. Owner đã đăng nhập hai tài khoản QA Admin/Manager để chụp; luồng đặt lại mật khẩu qua Mailpit đã được hướng dẫn, không ghi thông tin xác thực vào Git.

## Quality gates

| Gate | Giá trị tại CI source candidate / local đã ghi |
| --- | --- |
| Frontend unit | 534/534 |
| Backend unit | 1342/1342 |
| PostgreSQL integration | 194/194 (các suite riêng D06/D11 bổ sung) |
| B11 browser | 93/93 |
| Lighthouse Desktop | 100 performance / 100 a11y / 100 best practices / 92 SEO |
| List p95 max | 9,42 ms (<200) |
| Seat p95 | 5,49 ms (<100) |
| Services/API | 75,4% statements / 76,5% lines (local trước chốt; >=60%) |
| Initial gzip | 137,45 KB (local trước chốt; <=250 KB) |
| Workflow | [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679820), [D08](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679792), [D11](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679858), [D12 P2](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679726), [D12 P3](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679737), [D13](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49451679725): 6/6 PASS |

CI pull_request job có thể dùng merge-test SHA; run ở trên được gắn với PR HEAD b9070e6, không tự coi merge-test SHA là HEAD branch. Full PostgreSQL/B11/benchmark/D11-D13 sẽ do CI kiểm tra lại trên commit tài liệu mới; không chạy test ghi DB vào hai project QA đang giữ dữ liệu.

## Handoff và giới hạn

- A/B review trên cùng HEAD, A auth/profile/RBAC, B catalogue/layout/report/performance. Kiểm tra review comments, required checks và mergeability trước Ready. Không tự approve hoặc merge.
- D10 #42/#99 giữ quyền sở hữu Playwright five-flow, QA infrastructure và cloud/release. Xem phần bàn giao trong [README](README.md); chú ý catalogue seed/refresh, auth profile, booking/ownership, scoped `/api/v1/admin/showtimes`, redirects, email và media CSP.
- Thiết bị thật, WCAG AA toàn diện, cloud playback, quyền poster riêng và lecturer approval nhóm 3 chưa được xác nhận. Báo cáo/video/contribution sign-off thuộc #48/#123. Không tuyên bố S08 formally completed hoặc production PASS.

## Kiểm tra chốt tài liệu

Local gates 2026-12-15 11:39:31 +07:00 : services/API statements 75.4%, lines 76.5%; initial JS 137.45 KB gzip.

Read-only: cả hai project 7 service healthy, catalogue 24/4, 14/7/3, 19/4/1 format; 48 poster HTTP 200 JPEG và SHA-256 khớp manifest. Preflight 24 phim; frontend lint/unit/build/bundle, backend lint/services-API coverage, D11 native, OpenAPI check/lint/inventory/drift/generated lint, governance đều chạy thành công trước commit. CI của commit tài liệu chưa xác nhận lúc ghi. Không chạy seed, upgrade, reset volume hoặc thay dữ liệu.
