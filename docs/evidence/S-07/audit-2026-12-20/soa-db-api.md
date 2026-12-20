# Audit SOA, DB và API — 2026-12-20

Cây mã đọc tại HEAD `0fec0c5cc734468820cd092b2f316e8968468f43`; chỉ đọc tĩnh, không khởi động dịch vụ, không kiểm tra database runtime. Khớp nghĩa là khớp điểm được nêu, không bao hàm toàn bộ yêu cầu.

| Mục | Kỳ vọng | Thực tế file:dòng | Trạng thái | Action |
|---|---|---|---|---|
| SPA và ba service | SPA, Core, Payment, Notification | `frontend/src/main.jsx:20`; `backend/src/app.js:94`, `backend/src/payment-app.js:102`, `backend/src/notification-app.js:47`; `docker-compose.override.yml:77` | Khớp từng entry | Chưa kiểm runtime tại HEAD. |
| REST | Các service giao tiếp REST; trang web chính SPA | `backend/scripts/d13-route-inventory.mjs:42-47` loại riêng `GET /share/` HTML khỏi inventory REST; `backend/src/modules/share/share.routes.js:22` | Khớp có ngoại lệ HTML | Không mô tả tất cả HTTP endpoint là REST JSON; chưa kiểm exhaustively các client. |
| Ownership | Mỗi service chỉ truy cập dữ liệu sở hữu | `backend/db/migrations/20261210000500_c10_payment_logical_reference.cjs:2-4` bỏ FK sang Payment; `docs/database.md:269-292` mô tả ranh giới | Một phần / chưa xác minh | Đọc toàn bộ DB grants và chạy restricted integration trước nghiệm thu. |
| Startup/health/readiness | Có thứ tự khởi động, health và readiness | `docker-compose.override.yml:31-34`, `:105-110`, `:143-150`; `backend/src/app.js:94-104`, `backend/src/payment-app.js:102-111`, `backend/src/notification-app.js:47-48` | Khớp cấu hình | Chưa chạy Compose; staging HTTPS chưa xác minh – owner D. |
| Correlation | Theo dõi request qua service | `backend/src/notification-app.js:8`; `docs/api-contract.md:677` | Chưa xác minh toàn tuyến | Kiểm tra liên kết ID trong runtime log đã loại dữ liệu nhạy cảm. |
| ERD/cột | Tài liệu khớp migrations | `docs/database.md:3`; `backend/db/migrations/20261214000100_s08_profile.cjs:1-3`; `backend/db/migrations/20261214000200_s08_movie_archive.cjs:1-2` | Khớp ba cột S08 | Chưa đối chiếu từng bảng/cột của toàn bộ migration. |
| FK | ERD thể hiện thay đổi ownership Payment | `backend/db/migrations/20261210000500_c10_payment_logical_reference.cjs:2-4`; `docs/database.md:269-292` | Khớp mô tả ownership; chưa xác minh toàn ERD | Rà từng FK và rollback trên DB test. |
| Constraint/index | Tài liệu phản ánh constraints/index | `docs/database.md:333-338`; `backend/db/migrations/20261123000100_seat_couple_pairs.cjs:2-3`; `backend/db/migrations/20261206000100_c08_booking_history_indexes.cjs:1-8` | Một phần | Đối chiếu toàn bộ migration và EXPLAIN trên dữ liệu đại diện. |
| Transaction/concurrency | Khóa hàng và giao dịch hủy | `backend/src/modules/booking/booking.cancellation.service.js:107-123`; `docs/database.md:506-507` | Khớp cơ chế đại diện | Chưa chạy concurrent test. |
| Seed và migration | Có bootstrap, seed và thứ tự | `README.md:18-21`, `README.md:163-176`; `backend/package.json:22-24` | Một phần | Kiểm chứng migrate, rerun và upgrade trên release. |
| Routes/OpenAPI | Inventory mọi method/path đã mount | `backend/scripts/d13-route-inventory.mjs:33-57`; `docs/evidence/B-11/README.md:24` ghi 75 route lịch sử | Một phần | Chạy inventory trong bản sao tại `0fec0c5`: 77 runtime, 77 documented, missing/stale rỗng; xem [log](../route-inventory-round8.txt). [D13 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) `8d57521`: Role D báo đã đọc 77 operations; Role A chưa tự đọc raw log. |
| Methods/status/errors | Contract khớp runtime | `docs/api-contract.md:53-57`, `:74`; `backend/src/app.js:79-91`, `:126-136`; `backend/src/modules/booking/booking.routes.js:75` | Khớp ví dụ, chưa xác minh toàn bộ | Đối chiếu từng endpoint, status và middleware. |
| Filter/sort/pagination | API có hợp đồng và validation | `docs/api-contract.md:535`, `:576`; `docs/evidence/B-11/README.md:63-65` | Chưa xác minh toàn bộ | Kiểm tra DTO và phản hồi thật từng route. |
| Generation/lint | Zod, generator, Swagger và Redocly | `backend/package.json:28-32`, `:60-64`, `:72`; `backend/scripts/d13-openapi-check.mjs:184-198` | Khớp tooling khai báo | Chưa chạy lint/generation; inventory không chứng minh mọi schema, authorization hay response. |

## Defect ứng viên

Chưa xác nhận defect code từ kiểm tra tĩnh có giới hạn này. Những mục chưa đối chiếu không được xem là defect hoặc đã đạt.
