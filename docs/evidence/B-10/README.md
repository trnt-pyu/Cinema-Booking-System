# Evidence B-10 — Administrative Catalog Configuration & Booking Management UI (#119)

## 1. Bối cảnh & Phạm vi nghiệm thu

- **PR triển khai chính đã merge:** PR `#134` (`152b637`, nhánh `feat/B-10-admin-catalog-booking-ui`, đã được Role A và Role D approve trên `dc0700f`).
- **Nhánh follow-up cho `#119`:** `feat/B-10-followup-acceptance` tách từ `upstream/main` (`e363473`), candidate SHA kiểm chứng mã nguồn: `71cbbd1` (dải commit `13923e5..71cbbd1`).

### 1.1. Administrative Catalog Audit Matrix (Issue `#119` mục 1)

| Hạng mục quản trị | Owner | Tuyến UI / API thực tế | Trạng thái | Kiểm chứng chính |
| --- | --- | --- | --- | --- |
| **Movie** | Role B | `/admin/movies`, `GET/POST/PATCH/DELETE /api/v1/movies` | Đã có + hoàn thiện B-10 (`409 RESOURCE_IN_USE`, đóng modal xóa khi lỗi, `pagination.total`, nút `Thử lại`) | `backend/tests/movie.test.js`, `frontend/src/features/admin/admin.test.jsx` |
| **Genre** | Role B | Trường `movies.genre` trên `AdminMoviesPage.jsx`, lọc `GET /api/v1/movies?genre=...` trên `MovieFilters.jsx` | Đã có (không tạo bảng trùng lặp) | `backend/tests/movie.test.js`, `frontend/src/features/movies/movies.test.jsx` |
| **Cinema** | Role A | `/admin/cinemas`, `/api/v1/cinemas`, `/cinemas` công khai (`A-10` `#114`) | Đã có + xử lý `#115` (`getCinemas()` lặp đủ mọi trang) | `frontend/src/features/cinema/cinema.ui.test.jsx`, `movies.test.jsx` |
| **Room** | Role A | `/admin/rooms`, `/api/v1/rooms` | Đã có | `backend/tests/cinema.service.test.js`, `cinema.ui.test.jsx` |
| **Seat & Couple pair** | Role A / C | `/admin/rooms` sơ đồ ghế, `seats.couple_pair_id` | Đã có | `backend/tests/cinema.test.js`, `frontend/src/features/booking/SeatMap.test.jsx` |
| **Showtime** | Role B | `/admin/showtimes`, `/api/v1/showtimes`, `PATCH /:id/status` | Đã có + bổ sung nút `Thử lại` khi lỗi API | `backend/tests/showtime.test.js`, `frontend/src/features/admin/admin.test.jsx`, `admin.scope.test.jsx` |
| **Pricing** | Role B | `/admin/prices`, `/api/v1/prices` | Đã có + sửa hiển thị `0 ₫` bằng `??` và nút `Thử lại` | `backend/tests/showtime.test.js`, `frontend/src/features/admin/admin.test.jsx` |
| **Combo / Products** | Role B (UI & Admin CRUD) / Role C (Checkout & Snapshots) | `/admin/combos`, `/api/v1/admin/products` (`admin`-only), `GET /api/v1/products` (active-only) | Bổ sung B-10 + follow-up invalidate `['booking-products']` cho Checkout | `backend/tests/product.admin.test.js`, `frontend/src/features/admin/AdminCombosPage.test.jsx`, `b10.catalog-report-check.mjs` |
| **Booking Management UI** | Role B (UI) / Role C (`C-08` API) | `/admin/bookings`, `GET /api/v1/admin/bookings` | Bổ sung B-10 + follow-up `sortBy`/`sortOrder`, nút `Xóa bộ lọc`, contract test dùng trực tiếp `BookingService.serializeBooking` | `frontend/src/features/admin/AdminBookingsPage.test.jsx`, `b10.catalog-report-check.mjs` |
| **Reports** | Role B | `/admin/reports`, `/api/v1/reports/revenue`, `/api/v1/reports/occupancy` | Hoàn thiện B-10 (Recharts, `fromDate <= toDate`, Manager scope, loại trừ failed/refunded) | `backend/tests/report.test.js`, `frontend/src/features/admin/admin.test.jsx`, `b10.catalog-report-check.mjs` |

### 1.2. Các điểm bổ sung trong PR follow-up (`feat/B-10-followup-acceptance`)

1. **Combo Checkout cache invalidation (`13923e5`):** `AdminCombosPage.jsx` gọi `invalidateQueries({ queryKey: ['booking-products'] })` cùng `['products']` và `['admin-products']` để bước Checkout (`BookingFlowPage.jsx`) luôn đồng bộ ngay trong cùng phiên SPA.
2. **Admin Catalog UI polish (`13923e5`, `6ac7dba`, `2c0378e`, `71cbbd1`):**
   - `AdminMoviesPage.jsx`: tự đóng modal xác nhận xóa khi `DELETE` trả `409 RESOURCE_IN_USE`, hiển thị `role="alert"` rõ ràng, hiển thị `pagination.total` thay vì `movies.length`, và bổ sung nút `Thử lại`.
   - `AdminShowtimesPage.jsx`, `AdminPricesPage.jsx` & `admin.api.js`: bổ sung nút `Thử lại` khi tải API lỗi (có unit test khôi phục trên cả 3 trang trong `admin.test.jsx`); giữ state nhập giá dạng chuỗi và kiểm tra chuỗi rỗng/số nguyên `>= 0` (tránh `Number('') === 0` lưu nhầm ô trống thành `0 ₫`), so sánh số học `vip >= standard` / `couple >= vip`, đồng thời dùng `??` khi hiển thị để giữ nguyên vé `0 ₫` hợp lệ.
3. **Admin Bookings C-08 parity & live serializer PII test (`8a64f5e`, `6ac7dba`, `2c0378e`):**
   - `admin.api.js` & `AdminBookingsPage.jsx`: bổ sung sắp xếp `sortBy`/`sortOrder` theo contract `C-08` (`createdAt`, `startsAt`, `totalAmountVnd`), nút `Xóa bộ lọc`, và ánh xạ đầy đủ enum `confirmationStatus` (`not_required`, `pending`, `processing`, `completed`, `failed`, `refund_pending`, `refunded`).
   - `AdminBookingsPage.test.jsx`: bổ sung test đọc output thật từ `BookingService.prototype.serializeBooking` với `confirmation_status: 'completed'`, khẳng định hiển thị đầy đủ nhãn tiếng Việt, nút `Xóa bộ lọc` tự ẩn và gọi lại API không kèm tham số lọc/sắp xếp cũ, và không rò rỉ `guest_email` gốc, `guest_phone`, `provider_reference`, `idempotency_key`, `qr_token_hash`, `manual_code_hash`.
4. **Mở rộng PostgreSQL integration suite (`00acb06`, `6ac7dba`, `2c0378e`):** `backend/tests/integration/b10.catalog-report-check.mjs` bổ sung kiểm chứng thực tế trên `cinema_test` cho:
   - RBAC `401`/`403`, lọc `q`/`isActive`, header `Cache-Control: no-store`, và xóa combo chưa sử dụng (`DELETE 200`) trên `/api/v1/admin/products`;
   - Autocomplete `GET /api/v1/movies/search` và lọc kết hợp `cinemaId + date + timeSlot` loại trừ suất `draft`;
   - Báo cáo tỷ lệ lấp đầy `GET /api/v1/reports/occupancy` (`sold / total = 50%`, Manager `200` trong scope và `403 FORBIDDEN_CINEMA_SCOPE` ngoài scope);
   - Quản trị đặt chỗ `GET /api/v1/admin/bookings` (seed cả đơn thuộc `cinema2`, đơn Guest có `guest_email`/`guest_phone`, thanh toán có `provider_reference`/`idempotency_key`, và bản ghi `tickets` có `qr_token_hash`/`manual_code_hash`; xác minh Manager loại trừ đơn `cinema2`, mask `emailMasked`, và không lộ email/SĐT gốc, `qr_token_hash`, `manual_code_hash`, `provider_reference`, `idempotency_key`, `password_hash`).
5. **Đồng bộ ERD & Migration docs (`1ac637a`):** cập nhật bảng `PRODUCTS` trong Mermaid ERD và bổ sung mục migration số 12 (`20261206000200_b10_product_catalog_fields.cjs`) tại `docs/database.md`.

## 2. Kết quả kiểm chứng tự động (local trên candidate `71cbbd1`)

- **Môi trường local:** Windows, Node `v26.13.1`, npm `11.20.0`, Python `3.11.9` (không có Docker CLI và không có PostgreSQL `cinema_test` cục bộ).

| Nhóm kiểm tra | Lệnh thực tế | Kết quả | Chi tiết |
| --- | --- | --- | --- |
| Backend lint | `cd backend && npm run lint` | **PASS** | `0 errors` (4 warnings có sẵn trong `backend/coverage/` và `scripts/d11-business-smoke.mjs`) |
| Backend unit/contract tests | `cd backend && npx vitest run --pool=forks --maxWorkers=2` | **PASS** | **47/47 files, 478/478 tests** (gồm `product.admin.test.js` 12/12, `report.test.js` 20/20, `movie.test.js`, `openapi.contract.test.js` 4/4) |
| Backend D-11 native suite | `cd backend && npm run test:d11` | **PASS** | **26/26 tests** |
| OpenAPI YAML + route contract | `js-yaml` parse `docs/openapi.yaml` + `npx vitest run tests/openapi.contract.test.js` | **PASS** | `50` paths hợp lệ, đủ 7 path B-10/Catalog/Reports/Bookings; `4/4` contract tests PASS |
| Integration script syntax & lint | `node --check tests/integration/b10.catalog-report-check.mjs` & `npx eslint` | **PASS** | `0 errors`, `0 warnings` |
| Frontend lint | `cd frontend && npm run lint` | **PASS** | `0 errors` |
| Frontend unit/component tests | `cd frontend && NODE_OPTIONS='--no-experimental-webstorage' npx vitest run --pool=forks --maxWorkers=2` | **PASS** | **36/36 files, 353/353 tests PASS** trên `71cbbd1` (toàn bộ suite Role B: `AdminCombosPage.test.jsx` 6/6, `AdminBookingsPage.test.jsx` 10/10, `admin.test.jsx` 30/30, `admin.scope.test.jsx` 3/3, `movies.test.jsx` 29/29; cần `--no-experimental-webstorage` trên Node 26 để tránh xung đột `localStorage` của jsdom ở `auth.restore`/`BookingPages`, không cần trên Node 22 CI). |
| Frontend production build | `cd frontend && npm run build` | **PASS** | Built in `3.77s`; `index` 108.82 kB gzip, `AdminReportsPage` 129.75 kB gzip, `AdminBookingsPage` 4.49 kB gzip, `AdminCombosPage` 3.92 kB gzip |
| Frontend dependency audit | `cd frontend && npm audit --omit=dev` | **PASS** | `0 vulnerabilities` (bảo toàn `recharts@3.11.3` & `cross-spawn@7.1.2`) |
| PostgreSQL integration (`cinema_test`) | `npm run db:migrate && npm run test:integration` | **SKIP (local)** | Máy local không có Docker/PostgreSQL; xác minh tự động trên job `backend-db-integration` của GitHub Actions CI khi push PR |
| Docker Compose & D-08 image QA | `docker compose ...` | **SKIP (local)** | Máy local không cài Docker CLI; phối hợp môi trường QA cô lập theo quy định nhóm |
| Full-system Playwright E2E | Shared Playwright harness (`#99`) | **SKIP (local)** | Harness E2E 5 luồng chung do Role D quản lý tại `#99`; kiểm tra thủ công/E2E trên môi trường tích hợp |

## 3. Ghi chú cập nhật Google Docs (Bàn giao Issue `#119`)

- **Tab 03 — ERD & Database Design:** Đã đồng bộ bảng `PRODUCTS` (`description`, `is_active`, `created_at`, `updated_at`) và migration #12 `20261206000200_b10_product_catalog_fields.cjs` trong `docs/database.md`.
- **Tab 05 — Frontend Architecture & UI:** Bổ sung `/admin/combos` (`AdminCombosPage`), `/admin/bookings` (`AdminBookingsPage` có sort/filter/reset & modal chỉ đọc), Recharts trên `/admin/reports`, bộ lọc `timeSlot` trên `/movies` & `/movies/:id`, và hoàn thiện trạng thái `Thử lại`/modal trên các trang quản trị Role B.
- **Tab 06 — Booking & Payment Flow:** Checkout đọc combo đang mở bán từ `GET /api/v1/products`, invalidation cache `['booking-products']` khi Admin sửa danh mục; cập nhật giá combo không thay đổi snapshot `booking_items.unit_price_vnd`; xóa combo đã có đơn trả `409 RESOURCE_IN_USE`.
- **Tab 08 — Testing & Coverage:** Dẫn chiếu kết quả local `47/47` backend Vitest (`478/478`), `26/26` D-11 native, `353/353` frontend Vitest (với ghi chú Node 26 webstorage), `js-yaml` + `openapi.contract.test.js` (`4/4`), và suite PG `b10.catalog-report-check.mjs` trên CI.
- **Tab 09 — Performance & Usability:** Lazy-loading các trang Admin (`AdminBookingsPage` 4.49 kB gzip, `AdminCombosPage` 3.92 kB gzip, `AdminReportsPage` tách riêng chunk Recharts 129.75 kB gzip), giữ main chunk 108.82 kB gzip, bảo toàn dialog focus/description/WCAG AA contrast.
- **Tab 11 — Git History & Contributions:** Tham chiếu PR `#134` (`152b637`, merged) và PR `#164` trên nhánh `feat/B-10-followup-acceptance` (`Related #119`; phần E2E toàn hệ thống `#99` do Role D phụ trách xác nhận trước khi đóng `#119`).
