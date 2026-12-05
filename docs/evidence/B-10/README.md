# Evidence B-10 — Administrative Catalog Configuration & Booking Management UI (#119)

## 1. Phạm vi triển khai
- **Combo bắp nước (`products`):**
  - Migration `backend/db/migrations/20261206000100_b10_product_catalog_fields.cjs` bổ sung `description`, `is_active` (default `true`), `created_at`, `updated_at`.
  - Backend module `/api/v1/admin/products` (`GET/POST/PATCH/DELETE`, `admin`-only, `Cache-Control: no-store`, `DELETE` chặn `409 RESOURCE_IN_USE` nếu combo đã có trong `booking_items`).
  - `GET /api/v1/products` và `BookingRepository.calculateLockedTotals()` chỉ lấy combo `is_active = true`; giữ nguyên contract 4 trường và price snapshot của `booking_items`.
  - Frontend `/admin/combos` (`AdminCombosPage.jsx`) và mục sidebar **Combo Bắp Nước**.
- **Quản trị Booking (`/admin/bookings`):**
  - `AdminBookingsPage.jsx` tích hợp contract `GET /api/v1/admin/bookings` của C-08 (PR `#129`), hỗ trợ summary cards, filter `query`/`status`/`cinemaId`/`fromDate`/`toDate`, validate `fromDate <= toDate`, phạm vi Manager, modal Booking Detail chỉ đọc (không lộ PII/payment credentials, không sửa trạng thái trái business rules).
- **Reports & Public Catalog:**
  - `AdminReportsPage.jsx` tích hợp biểu đồ `Recharts` (doanh thu theo phim, xu hướng theo ngày, tỷ lệ lấp đầy theo rạp), `EmptyState` cho bảng theo rạp và nút `Thử lại`.
  - `ReportRepository` sửa fallback `tickets_sold ?? 0`; `report.schema.js` bổ sung ràng buộc `fromDate <= toDate`.
  - `GET /api/v1/movies` hỗ trợ `timeSlot=morning|afternoon|evening` theo `Asia/Ho_Chi_Minh`; `DELETE /api/v1/movies/:id` trả `409 RESOURCE_IN_USE` khi phim còn `showtimes`; `MovieFilters`, `MovieListPage`, `MovieDetailPage` hỗ trợ lọc khung giờ.

## 2. Kết quả kiểm chứng tự động (local)
- **Backend lint:** `cd backend && npm run lint` — `0 errors` (3 warnings có sẵn trong `backend/coverage/`).
- **Backend unit/contract tests:** `cd backend && npm test -- --run` — **34/34 files, 314/314 tests PASS** (gồm `tests/product.admin.test.js` 9/9, `tests/movie.test.js` 39/39, `tests/report.test.js` 19/19).
- **Frontend lint:** `cd frontend && npm run lint` — **0 errors**.
- **Frontend unit/component tests:** `cd frontend && npx vitest run --maxWorkers=2` — **28/28 files, 177/177 tests PASS** (lưu ý: chạy mặc định không giới hạn worker trên Windows có thể timeout 5000ms do tải CPU compile song song nhiều file test).
- **Frontend production build:** `cd frontend && npm run build` — **PASS** (`dist/` tạo thành công).
- **Integration syntax check:** `node --check backend/tests/integration/b10.catalog-report-check.mjs` & `npx eslint` — **PASS**.

## 3. Giới hạn & bước kiểm chứng thủ công / CI
- **PostgreSQL integration (`b10.catalog-report-check.mjs` & `db:migrate`):** Chưa chạy được local do máy local chưa khởi chạy `cinema_test` PostgreSQL với credential test (`docker` CLI không có sẵn, port 5433 refused, port 5432 sai credential); sẽ được kiểm chứng tự động qua job `backend-db-integration` trên GitHub Actions CI.
- **OpenAPI YAML check (`openapi-check`):** Máy local chưa cài `PyYAML`; sẽ được xác minh trên CI.
- **E2E / Browser checklist thủ công (sau khi khởi chạy stack + merge C-08 `#129`):**
  1. Đăng nhập `admin` -> mở `/admin/combos`: tạo combo mới, sửa giá, tạm ngưng bán, kiểm tra `POST /bookings` từ chối combo đã tắt và `DELETE` combo đã đặt trả `409 RESOURCE_IN_USE`.
  2. Mở `/admin/bookings` với tài khoản `admin` và `manager`: kiểm tra summary, lọc trạng thái/rạp/ngày, mở modal Chi tiết đảm bảo không có SĐT/email gốc/token và không lỗi Console/Network.
  3. Mở `/admin/reports`: kiểm tra biểu đồ Recharts doanh thu theo phim/ngày và lấp đầy hiển thị đúng, thử chuyển tài khoản Manager nhiều rạp.
  4. Mở `/movies` và `/movies/:id`: kiểm tra lọc khung giờ `Sáng/Chiều/Tối` đồng bộ URL `?timeSlot=...`.
