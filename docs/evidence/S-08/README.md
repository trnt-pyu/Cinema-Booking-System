# S-08 · #177 · kiểm tra cục bộ

Xem [checkpoint chính](PROGRESS.md), [bản kê media](media.json) và [quy trình vận hành](operations.md). Mỗi kết quả dưới đây giới hạn ở hành vi và SHA được ghi. [Danh sách route và số đo đã lọc](browser-08e720e.json).

Base main 5a5a4f7, tiếp nhận 63fcbe9 (public/booking) và 4e52419 (Notification). Không sửa D10. Đề gốc gồm 6 ảnh trong Project Requirements.zip, mục 2–4. Đối chiếu #159/#165, #168/#173, #160/#169/#172, #121/#122/#158/#161, #32/#176, #120/#143, #42/#99, #123/#48. Kết quả các PR trước chỉ là dữ kiện lịch sử.

| Acceptance | Đã kiểm tra | Phần còn lại |
| --- | --- | --- |
| A01 · 01 | PASS · Compose 08dab06, 3 profile Chrome, A mua rồi logout, Guest cùng email thất bại, A không thấy Guest, B không đọc được A, đối chiếu DB. PG S05/C08 08e720e | NOT VERIFIED · mọi biến thể Guest thành công và hủy trong browser tách biệt |
| A01 · 02 | PASS · 08dab06, đơn 823.000 qua API làm tăng doanh thu đúng rạp, hoàn về mức cũ sau cancel. Scope B12 và đối soát theo ngày VN | NOT VERIFIED · trạng thái tại lúc chụp UAT ngày 14/12 |
| A02 · 03 | PASS · 08e720e, 60/60 B11 trên các viewport được liệt kê, console, network, overflow và lỗi server bằng 0 | NOT VERIFIED · toàn bộ WCAG AA, mọi route và mọi viewport, bao gồm reset có token |
| A03 · 04 | PASS · 24 phim thật, oEmbed đúng tựa, ảnh cục bộ, nguồn và giấy phép trong manifest, 8 sản phẩm trả mô tả và ảnh qua API QA | NOT VERIFIED · quyền poster hãng của 5 phim, 2 ảnh tư liệu thay poster, nguồn phát hành của 3 kênh, phát thực tế từng trailer |
| A04 · 05 | PASS · 08e720e, hồ sơ và quyền qua PG, OpenAPI, RTL, PATCH qua Compose 08dab06 | Xem checkpoint riêng về quota bổ sung |
| A04 · 06 | PASS · 08e720e, RTL và PG kiểm tra ghế đôi, thời hạn, giá, retry, server confirmation. CDP xem checkout và giữ ghế | NOT VERIFIED · mọi biến thể lỗi payment trên điện thoại thật |
| A04 · 07 | PASS · 08e720e, lịch sử, chi tiết, OTP, QR, hợp đồng hủy và hoàn tiền qua B11, D06, PG | NOT VERIFIED · mọi trường hợp trên thiết bị thật |
| A04 · 08 | PASS · 08dab06, Mailpit 6 mẫu. 08e720e D11 26 native + 1 tích hợp | NOT VERIFIED · hộp thư ngoài QA, ngoài phạm vi |
| A03 · 09 | PASS · 08dab06, bootstrap, 39 đơn, rerun, check-in. 08e720e PG nâng cấp và bảo toàn booking | NOT VERIFIED · ngoại lệ quy mô nhóm, không tự kết luận C09 đã hoàn tất |
| A05 | PASS · 08e720e, 6 workflow và các ngưỡng cục bộ trong PROGRESS | 6/6 workflow cũng PASS tại ada4243. Đối chiếu lại SHA mới. Không dùng kết quả SHA cũ để phê duyệt |
| A06 | PASS · chỉ có Draft PR #178 | NOT VERIFIED · review độc lập A/B cùng HEAD |
| A07 | Bàn giao #42/#99 theo mục dưới | NOT VERIFIED · chưa tích hợp, chưa merge |

## Bằng chứng giao diện

B11 chụp form trống trước khi nhập dữ liệu Guest. Ảnh trước là lượt phát triển báo SHA gốc aa22454 có thay đổi cục bộ, chỉ dùng so sánh bố cục. Ảnh sau tại 08e720e. Không đính kèm ảnh thanh toán, OTP, tài khoản hoặc QR.

| Kích thước | Trước | Sau |
| --- | --- | --- |
| 360 × 800 | [Checkout](screenshots/before-checkout-360.png) | [Checkout](screenshots/08e720e-checkout-360.png) |
| 1280 × 900 | [Checkout](screenshots/before-checkout-1280.png) | [Checkout](screenshots/08e720e-checkout-1280.png) |

Trang chủ với phim đang chọn và ô tìm kiếm, chạy cục bộ trước commit trên nền ada4243. [360 px](screenshots/featured-home-360.png) · [1280 px](screenshots/featured-home-1280.png). B11 đạt 64/64, bao gồm logout và dashboard theo rạp. Nguồn poster trong [bản kê](media.json).

## Tái kiểm tra

Với Node và PostgreSQL 17, dùng riêng database cinema_test đã migrate, seed catalog cho B11. Đặt bí mật qua môi trường theo README. Chạy từng nhóm tuần tự khi đo để tránh nhiễu do build Docker. Không thay ngưỡng. Tại ce391c6 p95 lịch chiếu là 10,62 ms sau khi đã quan sát một lần FAIL 1.158,22 ms tại 08dab06 khi build đồng thời.

- frontend · npm run lint, npm run test:ci -- --maxWorkers=2, npm run build, npm run check:bundle. Trên Node 24 Windows đặt NODE_OPTIONS=--no-experimental-webstorage.
- backend · npm run lint, npm run test:coverage:services-api -- --coverage.thresholds.lines=60 --maxWorkers=2, npm run test:d11, npm run test:d11:integration, npm run test:d06:integration, npm run test:integration (Linux để kiểm tra SIGTERM), npm run openapi:lint, npm run openapi:inventory, npm run openapi:check-drift.
- backend · node scripts/b11-perf-benchmark.mjs --out ../.cache/s08/perf.json và node scripts/b11-live-browser-qa.mjs --out-dir ../.cache/s08/browser. Không đăng báo cáo thô.
- Repository · node --test .github/scripts/codeowners.test.mjs .github/scripts/project-automation.test.mjs.

## Bàn giao D10

Giữ nguyên Playwright và triển khai trong #42/#99. Sau khi S08 được tích hợp, chạy năm luồng dùng tài khoản QA riêng, làm mới lịch khi cần. Kiểm tra /profile, /account/bookings, /admin, /admin/reports, /admin/checkin và redirect /admin/system, /admin/payments. Xác minh receipt, hủy, đối soát Manager theo ngày tạo đơn, chi tiết suất khi mở link trực tiếp, media CSP và trailer trên origin phát hành. Không tái dùng số liệu hoặc bí mật QA S08. Chưa yêu cầu review. Khi đủ điều kiện, A kiểm tra auth, phạm vi và UI dùng chung, B kiểm tra phim, suất, giá và báo cáo trên cùng HEAD.

## UAT và giới hạn

Đọc DB cinema-demo tại thời điểm điều tra, không sửa. Chỉ có một đơn 823.000 VND tại CineNova Sài Gòn Center, customer, tạo 14/12/2026 20:23:31 ICT, suất 15/12 19:00. Lúc truy vấn booking cancelled, payment refunded. Không có đơn confirmed nào trong 08–14/12. ReportRepository lọc confirmed theo bookings.created_at, occupancy theo showtimes.starts_at trong ngày Việt Nam. Không thể kết luận trạng thái lúc chụp màn hình từ trạng thái hiện tại.

Booking repository ghi user_id NULL khi Guest và lọc theo user_id khi listMine. AuthProvider xoá cache khi logout. Kiểm tra thực tế với Guest thất bại không tái hiện việc nhập nhầm đơn, xem PROGRESS.
