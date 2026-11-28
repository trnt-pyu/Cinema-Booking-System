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
  3. `payment-service` gọi nội bộ `PATCH /internal/v1/bookings/:id/payment-result` sang `core-service` với header `X-Internal-Api-Key` $\rightarrow$ Booking chuyển sang `confirmed`, ghế chuyển sang `sold`, thời điểm thanh toán được lưu vào `payments.paid_at`, bản ghi `tickets` được tạo kèm mã QR.
  4. `core-service` gọi `POST /internal/v1/notifications/send-ticket` sang `notification-service` $\rightarrow$ Dịch vụ thông báo nhận yêu cầu (HTTP 202) và gửi email vé điện tử.
- **Kịch bản Failure Path:**
  - Nếu thanh toán thất bại (`simulateOutcome = failed`) hoặc hết hạn 10 phút $\rightarrow$ Ghế tự động hoàn lại trạng thái `available`, booking chuyển sang `cancelled`/`expired`.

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

Trong phạm vi Issue #22, Role B đã triển khai tách bundle theo route, sửa lỗi trợ năng (a11y), đo thực tế bằng **Lighthouse 13.6.0 (Desktop)** và chụp ảnh minh chứng trên 3 viewport chuẩn (`360px`, `768px`, `1280px`). Toàn bộ bằng chứng gốc được lưu tại `docs/evidence/B-08/`.

### 4.1. Danh Sách Tối Ưu Đã Thực Hiện

1. **Tách bundle theo route (`frontend/src/app/router.jsx`, `frontend/src/app/AppProviders.jsx`):** Tách toàn bộ các trang thứ cấp (`DashboardLayout`, `AuthForm`, `ProfilePage`, `AdminCinemasPage`, `AdminRoomsPage`, `MovieListPage`, `MovieDetailPage`, `AdminMoviesPage`, `AdminShowtimesPage`, `AdminPricesPage`, `AdminReportsPage`, `TicketLookupPage`, `TicketDetailPage`, `SeatMapPreview`, `UiShowcase`, `CinemaPlaceholder`, `AdminPlaceholder`) qua helper `lazyNamed` (`React.lazy`) + `Suspense` với fallback dùng chung `<LoadingState />`, bảo toàn `<ProtectedRoute>` RBAC và giữ **một `<TicketSessionProvider>` duy nhất tại `AppProviders.jsx`** (cùng `QueryClientProvider` và `AuthProvider`); giữ `PublicLayout` và `HomePage` tải trực tiếp để tối ưu LCP trang chủ.
2. **Tối ưu ảnh, chống Layout Shift & xử lý lỗi tải ảnh (`MoviePoster.jsx`, `MovieCard.jsx`, `MovieDetailPage.jsx`, `MovieSearchBar.jsx`, `AdminMoviesPage.jsx`, `01_movie_catalog.cjs`):** Tách component dùng chung `MoviePoster.jsx` (hỗ trợ cả chế độ `compact` cho thumbnail bảng quản trị & gợi ý tìm kiếm) có `width={300}` `height={450}` `decoding="async"` và fallback `onError` tự reset khi đổi `src`/route `:id`; bỏ `loading="lazy"` ở poster chính above-the-fold trên `MovieDetailPage` và gắn `fetchPriority="high"` để giữ CLS = `0`; thay thế URL poster bị hỏng của *Kung Fu Panda 4*.
3. **Chuẩn hóa Modal & Trợ năng bàn phím (`dialog.jsx`, `dialog.test.jsx`, `AdminMoviesPage.jsx`, `AdminShowtimesPage.jsx`, `AdminPricesPage.jsx`, `MovieDetailPage.jsx`, `AdminCinemaPages.jsx`):** Thống nhất shared component `<Dialog>` (`@/components/ui/dialog`) trên nền **`@radix-ui/react-dialog`** theo phiên bản đã merge ở `main` (#79 / `ADR-015`), giữ nguyên API `open`/`onClose` và khung cuộn an toàn trên mobile `360px` (`w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto`, loại bỏ `max-h-[90vh]` dư ở modal phim/suất chiếu), bổ sung `<DialogDescription>` cho cả 5 modal Role B (bao gồm cảnh báo xóa phim ở `AdminMoviesPage`) để liên kết `aria-describedby` và tránh cảnh báo Radix, giữ `p-4 pr-12` + `break-words` trên Trailer modal để tên phim dài không đè nút đóng ở `360px`, hỗ trợ đầy đủ **initial focus**, **focus trap** (`Tab`/`Shift+Tab`, bỏ qua phần tử ẩn/`tabIndex=-1`), **focus restoration** khi đóng (kể cả fallback khi trigger bị unmount), phím `Escape` (không tự đóng khi thiếu `onClose`) và nút đóng `type="button"` có `aria-label`. Đã kiểm thử tự động trong `frontend/src/components/dialog.test.jsx`, `admin.test.jsx`, `movies.test.jsx`, `router.integration.test.jsx`, `search.keyboard.test.jsx` (**79/79 frontend tests PASS**) và kiểm tra trình duyệt Chrome thật ở viewport `360px`/`768px`/`1280px` trên cả 6 modal Role B/Role A.
4. **Liên kết Label, Validation, Focus Ring, Combobox, Timezone & Tương phản WCAG AA (`PublicLayout.jsx`, `DashboardLayout.jsx`, `MovieSearchBar.jsx`, `MovieBadges.jsx`, `Admin*.jsx`, `HomePage.jsx`, `format.js`, `vietnam-time.js`):**
   - Thêm skip-to-main link (`#main-content`), `aria-label` cho ô tìm kiếm nhanh và sửa heading footer từ `<h4>` sang `<h2>` đúng thứ tự phân cấp.
   - Bổ sung `role="combobox"`, `aria-controls`, `aria-activedescendant`, điều hướng `ArrowUp`/`ArrowDown`/`Enter`/`Escape` và trạng thái lỗi `role="alert"` khi autocomplete gặp lỗi mạng cho `MovieSearchBar`; đồng bộ tìm kiếm BE (`movie.repository.js`) theo `title`/`genre`/`director`/`cast` và chuẩn hóa lọc/nhập/hiển thị ngày giờ theo `Asia/Ho_Chi_Minh` (`ADR-014`: `vietnamLocalInputToIso` ở `AdminShowtimesPage` và xác thực ngày lịch thực `isValidCalendarDate` ở Movie/Showtime/Report APIs để trả `400 VALIDATION_ERROR` cho ngày không tồn tại như `2026-02-30`, `2026-99-99`); thêm `role="tablist"`/`role="tab"`/`aria-selected` cho tab báo cáo ở `AdminReportsPage`.
   - Gắn đầy đủ `htmlFor`/`id`, `aria-invalid`, thông báo lỗi inline cạnh trường nhập (bao gồm `releaseDate` ở `AdminMoviesPage` và validation đầy đủ trước submit ở `AdminShowtimesPage`) cùng `focus:ring-2` / `focus-visible` ring (kể cả nút drawer mobile trong `DashboardLayout`).
   - Nâng tương phản màu đạt **WCAG AA (`>= 4.5:1`)**: nút `Đặt Vé` / `Xem Lịch Chiếu` (`bg-blue-700 text-white`), huy hiệu độ tuổi (`-700`), văn bản phụ ở footer (`text-slate-300` trên nền tối) và thay `text-slate-400` trên nền sáng bằng `text-slate-600` tại các trang/bảng/KPI Role B.
5. **Xử lý Error State & Metadata (`HomePage.jsx`, `frontend/index.html`):** Hiển thị shared `<ErrorState onRetry={...} />` khi `getMovies` ở trang chủ lỗi thay vì hiển thị nhầm trạng thái rỗng; bổ sung `<meta name="description">` chuẩn SEO và inline SVG favicon loại bỏ lỗi console `404 favicon.ico`.

### 4.2. Ma Trận Kiểm Thử Responsive & Bằng Chứng Ảnh (`360px` – `768px` – `1280px`)

*(Kiểm tra đầy đủ cả 3 viewport `360px`, `768px`, `1280px` cho cả trang khách hàng lẫn 4 trang quản trị + modal đang mở ở `360px` — toàn bộ đạt `scrollWidth <= innerWidth`, không tràn ngang).*

| Màn hình / Tính năng | Viewports đã chụp | Bằng chứng (`docs/evidence/B-08/`) | Kết quả |
| --- | --- | --- | :-----: |
| **Trang chủ (`/`)** | `360px`, `768px`, `1280px` | `home-360.png`, `home-768.png`, `home-1280.png` | **PASS** |
| **Danh mục Phim (`/movies`)** | `360px`, `768px`, `1280px` | `movies-360.png`, `movies-768.png`, `movies-1280.png` | **PASS** |
| **Chi tiết Phim & Lịch chiếu (`/movies/:id`)** | `360px`, `768px`, `1280px` | `movie-detail-360.png`, `movie-detail-768.png`, `movie-detail-1280.png` | **PASS** |
| **Quản trị Phim (`/admin/movies` + Modal)** | `360px`, `768px`, `1280px` | `admin-movies-360.png`, `admin-movies-modal-360.png`, `admin-movies-768.png`, `admin-movies-1280.png` | **PASS** |
| **Quản trị Suất chiếu (`/admin/showtimes`)** | `360px`, `768px`, `1280px` | `admin-showtimes-360.png`, `admin-showtimes-768.png`, `admin-showtimes-1280.png` | **PASS** |
| **Quản trị Bảng giá (`/admin/prices`)** | `360px`, `768px`, `1280px` | `admin-prices-360.png`, `admin-prices-768.png`, `admin-prices-1280.png` | **PASS** |
| **Báo cáo Thống kê (`/admin/reports`)** | `360px`, `768px`, `1280px` | `admin-reports-360.png`, `admin-reports-768.png`, `admin-reports-1280.png` | **PASS** |

### 4.3. Đo Lường Bundle Size Trước / Sau Tối Ưu (Target $\le 250\text{ KB}$ gzip)

Kết quả thực tế từ `npm run build` (Vite 8.3.8) sau khi tách route lazy loading:

| Chỉ số | Trước tối ưu (`S-03`) | Sau tối ưu (`B-08`) | Mục tiêu | Kết quả |
| --- | ---: | ---: | ---: | :--: |
| Chunk entry chính (`index-*.js`) | 537.84 kB (`153.04 kB` gzip, cảnh báo > 500 kB) | **344.71 kB (`107.33 kB` gzip)** | $\le 250\text{ KB}$ gzip | **PASS** |
| Tổng JS ban đầu cho trang `/` (`index` + `hooks` + `react` + runtime + `movie.api`) | `153.04 kB` gzip (1 chunk đơn) | **`138.61 kB` gzip** (đã tách 15+ route chunks) | $\le 250\text{ KB}$ gzip | **PASS** |
| Cảnh báo Vite chunk > 500 kB | Có cảnh báo | **Không còn cảnh báo** | Không cảnh báo | **PASS** |

### 4.4. Kết Quả Đo Thực Tế Lighthouse Desktop (Target Performance $\ge 80$)

Đo thực tế trên bản production preview (`vite preview` kết nối PostgreSQL backend thật tại `http://127.0.0.1:4173/`) bằng **Lighthouse 13.6.0 (`--preset=desktop`)** — báo cáo JSON gốc ban đầu lưu tại `docs/evidence/B-08/lighthouse-home-desktop.json` và bản đo lại sau đồng bộ `main` (#79/#80/#85/#87/#89/#90) lưu tại `docs/evidence/B-08/lighthouse-home-integrated.json` (**0 lỗi console**, đã hết 404 `favicon.ico`):

| Hạng mục / Chỉ số | Kết quả thực tế | Mục tiêu | Đánh giá |
| --- | :---: | :---: | :---: |
| **Performance** | **100 / 100** | $\ge 80$ | **PASS** |
| **Accessibility** | **100 / 100** (0 lỗi audit) | WCAG AA | **PASS** |
| **Best Practices** | **100 / 100** | — | **PASS** |
| **SEO** | **92 / 100** | — | **PASS** |
| First Contentful Paint (FCP) | **0.3 s** | — | Tốt |
| Largest Contentful Paint (LCP) | **0.3 s** | — | Tốt |
| Total Blocking Time (TBT) | **30 ms** | — | Tốt |
| Cumulative Layout Shift (CLS) | **0** | $\le 0.1$ | Tốt |
| Speed Index (SI) | **0.8 s** | — | Tốt |

---

## 5. Tổng Kết Nghiệm Thu Test Suites & Coverage Role B (B-09 / Issue #23)

Trong phạm vi hoàn tất tài liệu và nghiệm thu module của Issue #23, toàn bộ các chức năng của Role B đã được kiểm chứng bằng test suites tự động:

**Đo lại sau tích hợp `main` (#79) & hoàn thiện 5 modal Role B:** Lighthouse 13.6.0, desktop preset trên production preview kết nối backend PostgreSQL sandbox (`http://127.0.0.1:4173/`, một mẫu khi CPU rảnh): Performance **100/100**, Accessibility **100/100**, Best Practices **100/100**, SEO **92/100**, FCP `0.3 s`, LCP `0.3 s`, TBT `30 ms`, CLS `0`, SI `0.8 s`, **0 console errors**. Kết quả không đại diện đo tải hoặc môi trường production. Báo cáo thô: [lighthouse-home-integrated.json](evidence/B-08/lighthouse-home-integrated.json). Đã kiểm thử Browser QA thật (PostgreSQL + Express + SMTP capture local): tạo/sửa/xóa phim, tạo/trùng lịch `409`/mở bán suất chiếu, cập nhật bảng giá, báo cáo, RBAC `ProtectedRoute`, `Tab`/`Shift+Tab`/`Escape`/trả focus trên đủ 6 modal ở `360px` (gồm Trailer tên dài không đè nút đóng), và tra cứu vé OTP D-06 + huỷ phiên khi reload (`F5`). *(Lưu ý hành vi auth hiện tại của Role A trên `main`: reload `F5` trên `/admin/*` xóa `accessToken` trong bộ nhớ và chuyển về `/login`; sau khi đăng nhập lại, dữ liệu ghi xuống PostgreSQL hiển thị đầy đủ).*

### 5.1. Backend Test Suites (66 / 66 Tests PASS)

1. `tests/ticket.contract.test.js` (3 tests) – Hợp đồng dữ liệu vé và booking snapshot.
2. `tests/health.test.js` (4 tests) – Liveness, readiness và stubs.
3. `tests/movie.test.js` (27 tests) – CRUD phim, tìm kiếm autocomplete, bộ lọc rạp/ngày/trạng thái, phân trang, timezone Ho Chi Minh.
4. `tests/showtime.test.js` (21 tests) – Quản lý suất chiếu, thuật toán chống trùng lịch (+15p dọn phòng `409 SHOWTIME_OVERLAP`), bảng giá 3 loại ghế.
5. `tests/report.test.js` (11 tests) – Báo cáo doanh thu, tỷ lệ lấp đầy ghế ngồi, phân quyền RBAC rạp (`Admin` vs `Manager`).

### 5.2. Frontend Test Suites (34 / 34 Tests PASS)

1. `src/lib/format.test.js` (1 test) – Định dạng tiền tệ VND (`formatVnd`).
2. `src/layouts/layouts.test.js` (3 tests) – Định tuyến và cấu trúc PublicLayout, DashboardLayout.
3. `src/features/movies/movies.test.jsx` (15 tests) – API client fallback, MovieBadges, MovieCard, MovieFilters, MovieSearchBar, MovieListPage, MovieDetailPage.
4. `src/features/admin/admin.test.jsx` (15 tests) – CRUD API client, lỗi trùng lịch 409, chuyển trạng thái vận hành, render 4 trang Admin Movies, Showtimes, Prices, Reports.

---

## 6. Mục Tiêu Độ Phủ (Code Coverage Target)

- **Coverage mục tiêu:** $\ge 60\%$ cho toàn bộ các module backend API.
- **Bằng chứng kiểm thử:** Toàn bộ kết quả test và log báo cáo được sinh ra từ các lần chạy thực tế trên GitHub Actions CI và lưu trữ tại `docs/evidence/`.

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

## D-09 — Security verification

Run `npm run test:d09` and `npm run test:d09:integration` against a dedicated `cinema_test` database after migrations; the replay suite is also included in `test:integration`. Verify full regression and D-06 separately. See [D-09 security matrix](d09-security.md) and [evidence index](evidence/D-09/README.md). Local QA on 28/11/2026: 11/11 command groups PASS. See [QA report](evidence/D-09/01-local-qa-report.json). Final PR CI and real endpoint/cloud verification remain pending.
