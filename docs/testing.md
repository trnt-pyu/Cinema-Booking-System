# Testing Strategy & Test Plan (S-02)

Tài liệu quy chuẩn kế hoạch kiểm thử phần mềm cho hệ thống **Cinema Ticket Booking System** theo kiến trúc 3 dịch vụ Express và cơ sở dữ liệu PostgreSQL 17.

---

## 1. Hiện Trạng Kiểm Thử (Foundation)

- **Backend Unit & Contract Tests (Vitest + Supertest):**
  - Kiểm tra Liveness `/api/v1/health` và Readiness `/api/v1/ready`.
  - Kiểm tra stub 501 cho các route chưa triển khai.
  - Kiểm tra cấu trúc Ticket Contract Payload (`backend/tests/ticket.contract.test.js`).
- **Frontend Unit Tests (Vitest):**
  - Kiểm tra hàm định dạng tiền tệ VND (`frontend/src/lib/format.test.js`).
  - Kiểm tra cấu trúc Layouts và cây Route định tuyến (`frontend/src/layouts/layouts.test.js`).
- **Code Quality & CI:**
  - ESLint 9 kiểm tra cú pháp trên cả frontend và backend.
  - GitHub Actions chạy tự động trên mỗi Pull Request (`ci.yml` và `compose.yml`).

---

## 2. Kế Hoạch Kiểm Thử Tích Hợp (Integration Test Plan)

Giai đoạn sau S-02 tập trung triển khai các bài test tích hợp trên database PostgreSQL thật và kiểm thử luồng giao tiếp giữa 3 dịch vụ Express:

### 2.1. Kiểm Thử Luồng Tích Hợp 3 Dịch Vụ (Booking $\rightarrow$ Payment $\rightarrow$ Ticket $\rightarrow$ Notification)

- **Mục tiêu:** Xác minh tính toàn vẹn của chu trình đặt vé khép kín.
- **Kịch bản Happy Path:**
  1. Khách hàng gọi `POST /api/v1/bookings` trên `core-service` $\rightarrow$ Ghế được khóa trong 10 phút, booking tạo với trạng thái `pending`.
  2. Khách hàng gọi `POST /api/v1/payments/process` trên `payment-service` kèm `Idempotency-Key` $\rightarrow$ Thanh toán giả lập thành công (`succeeded`).
  3. `payment-service` gọi nội bộ `PATCH /internal/v1/bookings/:id/payment-result` sang `core-service` với header `X-Internal-Api-Key` $\rightarrow$ Booking chuyển sang `confirmed`, ghế chuyển sang `booked`, bản ghi `tickets` được tạo kèm mã QR.
  4. `core-service` gọi `POST /internal/v1/notifications/send-ticket` sang `notification-service` $\rightarrow$ Dịch vụ thông báo nhận yêu cầu (HTTP 202) và gửi email vé điện tử.
- **Kịch bản Failure Path:**
  - Nếu thanh toán thất bại (`simulateOutcome = failed`) hoặc hết hạn 10 phút $\rightarrow$ Ghế tự động hoàn lại trạng thái `available`, booking chuyển sang `failed`/`expired`.

### 2.2. Kiểm Thử Tranh Chấp & Giữ Ghế Đồng Thời (Concurrency & Atomic Seat Hold)

- **Mục tiêu:** Kiểm tra cơ chế khóa dòng nguyên tử `SELECT ... FOR UPDATE` trong transaction chống đặt trùng ghế.
- **Phương pháp thực hiện:**
  - Sử dụng công cụ chạy đồng thời (e.g. `Promise.all` trong Vitest hoặc k6) gửi đồng thời **10 đến 50 requests** tranh giành cùng một tập hợp ghế (ví dụ: ghế A1, A2 của suất chiếu S).
- **Tiêu chí nghiệm thu (Assertion):**
  - **Chỉ có duy nhất 1 request** nhận được phản hồi `201 Created` và giữ ghế thành công.
  - **Tất cả các request còn lại** đều nhận lỗi `409 Conflict` (`SEAT_ALREADY_HELD`).
  - Số lượng bản ghi `showtime_seats` ở trạng thái `held` cho các ghế đó trong database phải bằng đúng số ghế chọn, không có dữ liệu rác.

### 2.3. Kiểm Thử Tính Lũy Nghiệm Thanh Toán (`Idempotency-Key`)

- **Mục tiêu:** Đảm bảo khách hàng không bị trừ tiền hoặc tạo vé 2 lần khi click đúp hay lỗi mạng retry.
- **Kịch bản kiểm thử:**
  1. Gửi request thanh toán lần 1 với `Idempotency-Key: KEY_123` $\rightarrow$ Nhận kết quả thành công (`paymentId_1`).
  2. Gửi lại request lần 2 với cùng `Idempotency-Key: KEY_123` và cùng payload $\rightarrow$ Hệ thống không thực hiện lại giao dịch mà trả về đúng kết quả cũ (`paymentId_1`, HTTP 200).
  3. Gửi request lần 3 với cùng `Idempotency-Key: KEY_123` nhưng payload khác (thay đổi `amountVnd` hoặc `bookingId`) $\rightarrow$ Hệ thống lập tức từ chối với lỗi `409 IDEMPOTENCY_CONFLICT`.

### 2.4. Kiểm Thử Chính Sách Hủy Vé & Khung Thời Gian (Cancellation Window)

- **Kịch bản 1 (Trước giờ chiếu $\ge 120$ phút):**
  - Tạo booking `confirmed` cho suất chiếu bắt đầu sau 3 giờ (`starts_at - now = 180 phút`).
  - Gửi yêu cầu `POST /api/v1/bookings/:id/cancel` $\rightarrow$ Nhận `200 OK`, Core Service gọi `payment-service` hoàn tiền 100%, ghế được giải phóng về `available`.
- **Kịch bản 2 (Trước giờ chiếu $< 120$ phút):**
  - Tạo booking `confirmed` cho suất chiếu bắt đầu sau 60 phút (`starts_at - now = 60 phút`).
  - Gửi yêu cầu `POST /api/v1/bookings/:id/cancel` $\rightarrow$ Hệ thống từ chối với mã lỗi `422 Unprocessable` (`CANCELLATION_WINDOW_EXPIRED`), vé và ghế giữ nguyên.

### 2.5. Kiểm Thử Xung Đột Lịch Chiếu Phòng (Showtime Overlap Conflict)

- **Mục tiêu:** Bảo đảm không thể tạo hai suất chiếu trùng giờ trong cùng một phòng chiếu.
- **Kịch bản:**
  - Phòng 1 đã có suất chiếu từ `14:00` đến `16:00` (+ 15 phút dọn vệ sinh $\rightarrow$ `16:15`).
  - Cố gắng tạo suất chiếu mới trong Phòng 1 bắt đầu lúc `15:30` đến `17:30` $\rightarrow$ Nhận lỗi `409 Conflict` (`SHOWTIME_OVERLAP`).
  - Tạo suất chiếu mới trong Phòng 1 bắt đầu lúc `16:20` $\rightarrow$ Tạo thành công `201 Created`.

---

## 3. Kiểm Thử End-to-End (E2E) & Giao Diện

- **Playwright Test Suite:**
  - Luồng 1: Đăng ký $\rightarrow$ Xác thực email $\rightarrow$ Đăng nhập.
  - Luồng 2: Tìm kiếm phim $\rightarrow$ Lọc suất chiếu $\rightarrow$ Chọn ghế $\rightarrow$ Thanh toán simulator $\rightarrow$ Xem vé QR.
  - Luồng 3: Staff đăng nhập $\rightarrow$ Quét mã QR check-in $\rightarrow$ Xác minh vé đổi trạng thái sang `checked_in`.
- **Responsive & Accessibility Testing:**
  - Kiểm tra hiển thị tại 3 breakpoint: `360px` (mobile), `768px` (tablet), `1280px` (desktop).
  - Kiểm tra độ tương phản màu và hỗ trợ điều hướng bàn phím (tab navigation, ARIA attributes).

---

## 4. Báo Cáo Tối Ưu Hiệu Năng & Trợ Năng Frontend Role B (B-08 / Issue #22)

Trong phạm vi Issue #22, Role B đã hoàn thiện tối ưu hóa hiệu năng, giao diện responsive và các tiêu chuẩn trợ năng (a11y) trên toàn bộ các trang Khách hàng và Quản trị Admin:

### 4.1. Ma Trận Kiểm Thử Responsive (360px - 768px - 1280px)

| Màn hình / Tính năng                                                 | Mobile (360px)                                                                                                        | Tablet (768px)                                                          | Desktop (1280px)                                                                   | Kết quả kiểm thử |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | :--------------: |
| **Trang chủ & Danh mục Phim (`/`, `/movies`)**                       | Lưới phim 1 cột (`grid-cols-1`), thanh tìm kiếm co giãn linh hoạt, menu hamburger mobile.                             | Lưới phim 2-3 cột (`sm:grid-cols-2 md:grid-cols-3`), bộ lọc chia 2 cột. | Lưới phim 4 cột (`lg:grid-cols-4`), bộ lọc chia 4 cột đầy đủ, hero banner mở rộng. |  **ĐẠT (PASS)**  |
| **Chi tiết Phim & Lịch chiếu (`/movies/:id`)**                       | Poster xếp dọc trên tiêu đề, tab ngày chiếu cuộn ngang mượt mà (`overflow-x-auto`), lưới giờ chiếu 2 cột.             | Poster chia 2 cột với thông tin phim, lưới giờ chiếu 4 cột.             | Khung thông tin rộng (`max-w-7xl`), lưới giờ chiếu 6 cột gom theo cụm rạp.         |  **ĐẠT (PASS)**  |
| **Quản trị Phim & Suất chiếu (`/admin/movies`, `/admin/showtimes`)** | Bảng dữ liệu có thanh cuộn ngang `overflow-x-auto` không vỡ khung, modal form chiếm 100% màn hình có padding an toàn. | Bảng dữ liệu hiển thị rõ cột poster và trạng thái, bộ lọc chia 2 cột.   | Bảng dữ liệu mở rộng tối đa, đầy đủ thao tác nút chuyển trạng thái và sửa/xóa.     |  **ĐẠT (PASS)**  |
| **Báo cáo Thống kê (`/admin/reports`)**                              | 4 thẻ KPI xếp dọc 1 cột, biểu đồ thanh tiến trình co giãn theo chiều ngang.                                           | 4 thẻ KPI chia 2 cột, bảng doanh thu theo rạp cuộn ngang an toàn.       | 4 thẻ KPI dàn hàng ngang 4 cột, biểu đồ doanh thu và bảng lấp đầy đầy đủ chi tiết. |  **ĐẠT (PASS)**  |

### 4.2. Kiểm Thử Khả Năng Tiếp Cận & Trợ Năng (Accessibility / a11y)

- **Điều hướng bàn phím (Keyboard Navigation):**
  - Mọi trường `input`, `select`, `button` đều nhận focus với viền sáng rõ ràng (`focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500`).
  - Ô tìm kiếm autocomplete `MovieSearchBar` hỗ trợ phím `Escape` để đóng dropdown gợi ý ngay lập tức, phím `Enter` để submit tìm kiếm toàn bộ danh mục.
  - Hỗ trợ click outside tự động đóng dropdown gợi ý phim và modal.
- **Thuộc tính ARIA:**
  - Bộ chọn trạng thái sử dụng `role="tablist"` và `role="tab"` kèm `aria-selected` phản ánh trạng thái kích hoạt.
  - Autocomplete search sử dụng `aria-label="Tìm kiếm phim"`, `aria-autocomplete="list"`, `aria-expanded`, danh sách gợi ý mang `role="listbox"` và từng mục mang `role="option"`.
  - Phân trang có `aria-label="Phân trang danh sách phim"` và `aria-current="page"`.
- **Tối ưu hóa hình ảnh:**
  - Toàn bộ thẻ `<img>` poster phim đều trang bị `loading="lazy"` để tối ưu thời gian tải trang và thuộc tính `alt` mô tả tên phim rõ ràng cho screen readers.

### 4.3. Đo Lường Kích Thước Gói JavaScript (Bundle Size Target $\le 250\text{ KB}$)

Theo yêu cầu của Issue #22, gói JavaScript ban đầu khi build production phải đảm bảo $\le 250\text{ KB}$ gzipped. Kết quả đo thực tế từ `npm run build` (Vite 8):

```text
vite v8.3.8 building client environment for production...
✓ 167 modules transformed.
dist/index.html                   0.42 kB │ gzip:   0.29 kB
dist/assets/index-Dl252R7w.css   51.10 kB │ gzip:   9.04 kB
dist/assets/index-D-ehMRkB.js   490.43 kB │ gzip: 138.17 kB
✓ built in 458ms
```

👉 **Kết luận:** Kích thước JS gzipped ban đầu đạt **138.17 kB**, thấp hơn rất nhiều so với ngưỡng giới hạn **250 kB** (đáp ứng 100% mục tiêu hiệu năng).

---

## 5. Tổng Kết Nghiệm Thu Test Suites & Coverage Role B (B-09 / Issue #23)

Trong phạm vi hoàn tất tài liệu và nghiệm thu module của Issue #23 (sau khi hợp nhất PR #68 `fix/B-review-rbac`), toàn bộ bộ kiểm thử tự động trên `main` đã được chạy lại và lưu log thực tế tại `docs/evidence/B-09/`:

### 5.1. Backend Test Suites (`108 / 108` Vitest PASS + `9 / 9` PostgreSQL Integration PASS)

- **Role B — Vitest (`72` tests, log tại `docs/evidence/B-09/backend-tests-and-coverage.txt`):**
  1. `tests/movie.test.js` (`33` tests) – CRUD phim, tìm kiếm autocomplete, bộ lọc rạp/ngày/trạng thái, phân trang, timezone `Asia/Ho_Chi_Minh`, bảo vệ JWT/RBAC (`401`/`403`) cho thao tác Admin.
  2. `tests/showtime.test.js` (`25` tests) – Quản lý suất chiếu, chống trùng lịch `+15p` (`409 SHOWTIME_OVERLAP`), chuyển trạng thái chặt (`422 INVALID_STATUS_TRANSITION`), chặn đổi phòng khi không ở `draft`/đã có ghế (`409 ROOM_CHANGE_NOT_ALLOWED`), bảng giá 3 loại ghế, kiểm tra phạm vi cụm rạp Manager (`403`).
  3. `tests/report.test.js` (`14` tests) – Báo cáo doanh thu & tỷ lệ lấp đầy, từ chối đơn chưa thanh toán, phân quyền JWT/RBAC rạp (`Admin` vs `Manager`).
- **Các module khác trên `main` — Vitest (`36` tests):**
  - `tests/health.test.js` (`5`), `tests/auth.service.test.js` (`5`), `tests/auth.controller.test.js` (`7`), `tests/auth.routes.test.js` (`5`), `tests/ticket.contract.test.js` (`7`), `tests/ticket.issuance.test.js` (`2`), `tests/ticket.lookup.test.js` (`5`).
- **PostgreSQL Integration Tests (`9 / 9` PASS trên DB `cinema_test`, log tại `docs/evidence/B-09/backend-integration.txt`):**
  - `tests/integration/showtime.concurrency-check.mjs` (Role B) – xác minh khóa hàng `SELECT ... FOR UPDATE` chống trùng lịch đồng thời, luồng trạng thái chặt và bảo vệ ghế `held`/`booked` khi đổi phòng trên PostgreSQL thật.
  - `tests/integration/ticket.db-check.mjs` & `tests/integration/ticket.issuance-check.mjs` (Role D).

### 5.2. Frontend Test Suites (`42 / 42` Vitest PASS trên `main`)

Log thực tế lưu tại `docs/evidence/B-09/frontend-tests.txt`:

1. `src/lib/format.test.js` (`1` test) – Định dạng tiền tệ VND (`formatVnd`).
2. `src/layouts/layouts.test.js` (`3` tests) – Định tuyến và cấu trúc `PublicLayout`, `DashboardLayout`.
3. `src/features/movies/movies.test.jsx` (`15` tests) – API client, `MovieBadges`, `MovieCard`, `MovieFilters`, `MovieSearchBar`, router phim.
4. `src/features/admin/admin.test.jsx` (`16` tests) – CRUD API client, `409 SHOWTIME_OVERLAP`, chuyển trạng thái, đọc động `cinemaId` từ JWT in-memory, render 4 trang Admin.
5. `src/components/design-system.test.jsx` (`4` tests, Role A) và `src/features/tickets/ticket.api.test.js` (`3` tests, Role D).

*(Lưu ý: PR #81 của `B-08` bổ sung thêm 3 test lazy route/a11y nâng tổng frontend tests lên `45 / 45` sau khi merge).*

---

## 6. Kết Quả Đo Độ Phủ Mã Nguồn & Hiệu Năng API Thực Tế (B-09 / Issue #23)

### 6.1. Độ Phủ Mã Nguồn Backend (Code Coverage Target $\ge 60\%$)

Đo thực tế trên `backend/` bằng `@vitest/coverage-v8` (`vitest run --coverage`, loại trừ `src/server.js`), log đầy đủ tại `docs/evidence/B-09/backend-tests-and-coverage.txt`:

| Phạm vi / Module | Statements | Branches | Functions | Lines | Đánh giá ($\ge 60\%$ Lines & Stmts) |
| --- | ---: | ---: | ---: | ---: | --- |
| **`src/modules/movie` (Role B)** | **74.34%** | **65.67%** | **70.00%** | **74.28%** | **Đạt ($\ge 60\%$ cả 4 chỉ số)** |
| **`src/modules/report` (Role B)** | **68.98%** | 42.57% | **68.18%** | **70.19%** | **Đạt Lines/Stmts/Funcs** (`Branches < 60%`) |
| **`src/modules/showtime` (Role B)** | **60.36%** | 52.75% | 55.17% | **61.29%** | **Đạt Lines & Stmts** (`Branches/Funcs < 60%`) |
| **`src/middleware/auth.middleware.js` (RBAC)** | **78.26%** | **75.55%** | **100.00%** | **85.36%** | **Đạt ($\ge 60\%$ cả 4 chỉ số)** |
| **Toàn bộ Backend (`All files`)** | 59.32% | 48.42% | 57.92% | **60.60%** | **Đạt theo Lines (`60.60%`)**; Stmts/Branches/Funcs `< 60%` do module của Role khác chưa có unit test |

*(Lưu ý kỹ thuật: các file `*.repository.js` có 0% trong Vitest unit test vì dùng mock repository, nhưng `showtime.repository.js` đã được kiểm thử trực tiếp trên PostgreSQL thật trong `tests/integration/showtime.concurrency-check.mjs`).*

### 6.2. Đo Thời Gian Phản Hồi API Danh Sách Phim (Target $< 200\text{ ms}$) & Tổng Hợp B-09

- **Latency `GET /api/v1/movies?page=1&limit=10` trên PostgreSQL thật (`cinema_dev`, 20 mẫu, log tại `docs/evidence/B-09/movie-api-latency.txt`):**
  - `min`: **4.79 ms** · `avg`: **7.15 ms** · `p95`: **21.87 ms** · `max`: **21.87 ms** (đạt mục tiêu **$< 200\text{ ms}$** theo `docs/requirements.md` §7.3).
- **Hiệu năng & Trợ năng Frontend (`B-08` / PR #81):** Lighthouse 13.6.0 Desktop đạt **Performance 100/100** ($\ge 80$), **Accessibility 100/100**, **CLS 0**, chunk JS chính giảm xuống **344.56 kB (`107.68 kB` gzip $\le 250\text{ KB}$)** kèm 17 ảnh responsive tại `docs/evidence/B-08/` (sẽ hợp nhất vào `main` khi PR #81 merge).
- **Tổng hợp PR/commits, bài học kỹ thuật, nội dung thuyết minh vấn đáp & các mục đang chờ Role A/C:** Xem chi tiết tại `docs/evidence/B-09/README.md`.

## 7. S-03 – Core Modules Integration Verification

**Integration PR:** #63  
**Main commit:** `d2f11b3`

Các module Authentication, Shared Design System, Movie, Showtime, Pricing và Reports đã được tích hợp vào `main`.

GitHub Actions CI và Docker Compose Smoke Test tại PR #63 đã chạy thành công.

Kết quả kiểm thử chi tiết được lưu tại:

`docs/evidence/S-03/README.md`

Các file log, ảnh chụp và kết quả test nằm trong `docs/evidence/S-03/`.

**Phần chưa hoàn thiện:** Full Cinema/Room management, RBAC/cinema scope, Booking/Payment integration và các chức năng Ticket/Check-in.

S-03 chỉ được đánh dấu Done khi toàn bộ Acceptance Criteria trong Issue #45 được nghiệm thu.

---

## D-04 â€“ Automated CI & PostgreSQL Integration Verification

GitHub Issue: #36. The source of truth is `.github/workflows/ci.yml`, `.github/workflows/compose.yml` and `docs/ci-debugging.md`.

| Check                                          | Tool                                  | Execution                                                                     |
| ---------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| Backend lint and unit/contract tests           | ESLint, Vitest                        | `npm run lint`, `npm run test:ci`                                             |
| Frontend lint, unit tests and production build | ESLint, Vitest, Vite                  | `npm run lint`, `npm run test:ci`, `npm run build`                            |
| PostgreSQL integration                         | PostgreSQL 17, Knex, Node test runner | `npm run db:migrate`, `npm run test:integration`                              |
| Compose config validation                      | Docker Compose                        | `docker compose config --quiet`                                               |
| OpenAPI YAML syntax/required paths             | Python/PyYAML                         | Parse `docs/openapi.yaml` and verify three Ticket endpoints                   |
| Compose smoke runtime                          | Docker Compose                        | Build/start `db`, `backend`, `frontend`, health/readiness and idempotent seed |

The PostgreSQL job starts a **separate database named `cinema_test`**. The D-04 database test checks migrations, `UNIQUE(booking_seat_id)`, `UNIQUE(qr_token_hash)`, Ticket foreign keys and atomic SQL status updates. Test fixtures are rolled back. It does not test the D-05/06/07 implementation.

Check results and artifacts in GitHub Actions. **Do not mark PASS without a link to a successful workflow run**. The CI failure-propagation test uses a separate temporary PR that must **never be merged**; record its red workflow URL as negative-case evidence.

Debug instructions: `docs/ci-debugging.md`. GitHub PR and CI links: add after D-04 PR has run.
