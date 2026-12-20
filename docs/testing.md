# Testing Strategy & Test Plan (S-02)

> **S08 · #177** Xem [ma trận S08](evidence/S-08/README.md). Tách PostgreSQL cinema_test và Compose QA khỏi dữ liệu người dùng. B11 thực hiện CDP và Lighthouse. D10 sở hữu Playwright tích hợp, năm luồng nghiệp vụ và triển khai.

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
  3. Gửi request lần 3 với cùng `Idempotency-Key: KEY_123` nhưng `bookingId` hoặc `simulateOutcome` khác $\rightarrow$ Hệ thống lập tức từ chối với lỗi `409 IDEMPOTENCY_CONFLICT`.

Kiểm thử PostgreSQL C-06/D-05 chạy qua Payment Service và Core callback thật:

```powershell
$env:TEST_DATABASE_URL = "<connection-to-isolated-cinema_test>"
node --test backend/tests/integration/payment.process-check.mjs backend/tests/integration/payment.confirmation-check.mjs
```

Kịch bản bao gồm thanh toán thành công/thất bại, hold hết hạn, quyền sở hữu Customer/Guest, stale role, retry cùng key, xung đột key, hai request đồng thời, HMAC/replay conflict, Core outage, callback response bị mất, durable reconciliation và phát hành đúng một Ticket.

### 2.4. Kiểm Thử Chính Sách Hủy Vé & Khung Thời Gian (Cancellation Window)

- **Kịch bản 1 (Trước giờ chiếu $\ge 120$ phút):**
  - Tạo booking `confirmed` cho suất chiếu bắt đầu sau 3 giờ (`starts_at - now = 180 phút`).
  - Gửi yêu cầu `POST /api/v1/bookings/:id/cancel` $\rightarrow$ Nhận `200 OK`, Core Service gọi `payment-service` hoàn tiền 100%, ghế được giải phóng về `available`.
- **Kịch bản 2 (Trước giờ chiếu $< 120$ phút):**
  - Tạo booking `confirmed` cho suất chiếu bắt đầu sau 60 phút (`starts_at - now = 60 phút`).
  - Gửi yêu cầu `POST /api/v1/bookings/:id/cancel` $\rightarrow$ Hệ thống từ chối với mã lỗi `422 Unprocessable` (`CANCELLATION_TOO_CLOSE`), vé và ghế giữ nguyên.

### 2.4.1. C-10 — Cancellation/Refund Regression và Evidence

Thiết lập `TEST_DATABASE_URL` trỏ đúng database cô lập `cinema_test`, migrate trước khi chạy:

```powershell
$env:TEST_DATABASE_URL = "<connection-to-isolated-cinema_test>"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
cd backend
npm run db:migrate
npm run test:integration
```

Các case C-10 được đặt trong
`backend/tests/integration/booking.cancellation-check.mjs`:

- Customer đúng/chệch quyền sở hữu; Guest OTP sai, hợp lệ và durable consume.
- Mốc hủy chính xác theo policy 120 phút; Ticket đã check-in bị từ chối.
- Request lặp không gọi refund lần hai; ghế/ticket/booking nhất quán.
- Lost response giữ `refund_pending`; definitive `REFUND_FAILED` giữ Booking/Ticket usable.
- Concurrent cancellation/check-in chỉ cho một luồng thắng.
- `payment.reconciliation-runner.test.js` xác nhận shutdown dừng timer, chờ reconciliation đang chạy và chỉ đóng database sau khi HTTP/reconciliation drain xong.

Smoke public API qua Core, Payment, Notification và Mailpit dùng project Compose
cô lập theo #146. Seed/cleanup fixture bằng owner của database thử nghiệm, không
nới quyền runtime. Với Compose và Notification overlay đã khởi động, chạy:

```bash
docker compose -f docker-compose.yml -f docker-compose.notification.yml exec -T -e C10_QA_ONLY=1 backend node scripts/c10-compose-smoke.mjs
```

Chạy riêng với `C10_PAYMENT_OWNERSHIP_ENABLED=true` cho cả Core và Payment,
và với `false` nếu kiểm tra legacy. Owned giữ pending khi thiếu confirmation
hoặc có refund chưa có terminal proof; không suy ra 422. Xóa project/volumes
thử nghiệm sau khi kiểm tra; receipt Notification nằm ở database riêng.
Smoke này không thay thế restricted-role hoặc joint shutdown/restart acceptance trên Compose.

Joint graceful shutdown và restart acceptance cần một Compose project mới, dùng
`C10_PAYMENT_OWNERSHIP_ENABLED=true`, D12 signing keys, Notification DB và Mailpit
riêng. Project name bắt buộc theo dạng `c10-drain-<8 hex>`; env file chứa credentials
phải nằm ngoài Git. Script khóa Payment advisory lock và Notification receipts,
xác nhận refund recovery, cancellation notification và hai Ticket delivery request
đang thực sự chờ, gửi SIGTERM cho Core, kiểm tra drain trước grace period 45 giây,
sau đó restart và xác nhận intent durable được recover. Đây là smoke một lần trên
project mới; script chỉ xóa Mailpit mailbox của project QA được chỉ định.

Kết quả local/manual trước đó tại project cô lập `c10-drain-f03efb52` được chạy trên
working tree `af718a8` với harness trong diff `d4236d5`; mốc này ghi pre-stop Core
exit `0` trong `1191ms`, joint graceful shutdown exit `0` trong `695ms`, restart
state trước recovery có outbox `processing`, và restart state sau recovery hoàn tất.

Kết quả fresh rerun tại project cô lập `c10-drain-2956a495` được chạy đúng HEAD
`bdf759e6c4fe9ac3252eb5a088851ed0fece4b8c` đã thêm snapshot ngay sau joint exit `0`
và trước `startCore()`: intent `completed`, outbox `completed`, reservation `refunded`,
notification `sent`, `3` notification receipts, `1` cancellation mail, và `1` Ticket
mail cho guest cùng `1` cho customer. Joint stop `747ms`; pre-stop `427ms`; stopped
restart `315ms`. Đây là bằng chứng tách rõ drain khỏi recovery sau restart.
Đây là số đếm của lần chạy được báo cáo, không phải bảo đảm rằng harness yêu cầu
cả hai Ticket mail phải hiện diện; assertions chỉ chặn mail trùng. Tổng receipt
không phân biệt loại sự kiện.
Hạ project và volume sau khi chạy.

```bash
docker compose --project-name "$C10_COMPOSE_PROJECT" --env-file "$C10_COMPOSE_ENV_FILE" \
  -f docker-compose.yml -f docker-compose.notification.yml \
  up -d --build backend payment-service notification-service notification-db mailpit
C10_QA_ONLY=1 C10_COMPOSE_PROJECT="$C10_COMPOSE_PROJECT" \
  C10_COMPOSE_ENV_FILE="$C10_COMPOSE_ENV_FILE" \
  node backend/scripts/c10-compose-drain-check.mjs
docker compose --project-name "$C10_COMPOSE_PROJECT" --env-file "$C10_COMPOSE_ENV_FILE" \
  -f docker-compose.yml -f docker-compose.notification.yml down -v
```

Nghiệm thu này không loại bỏ restricted-role deployment blocker. `C10_PAYMENT_ROW_LOCK`
vẫn được giữ ở chế độ fail-closed. Việc gỡ blocker thuộc cutover/role configuration
được owner runtime phê duyệt; không cấp quyền truy cập Payment cho Core để bỏ negative SQL.

Kiểm tra nhanh không cần database:

```powershell
cd backend
npx vitest run tests/booking.cancellation.test.js tests/booking.cancellation.routes.test.js tests/openapi.contract.test.js tests/payment.reconciliation-runner.test.js

cd ../frontend
npx vitest run src/features/booking/booking.api.test.js src/features/tickets/ticket.api.test.js src/layouts/layouts.test.js
```

Kết quả lịch sử của phiên triển khai trước: backend full Vitest **459/459 PASS**,
frontend full Vitest **294/294 PASS**, frontend production build **PASS**. PostgreSQL integration và Playwright/Mailpit
chưa được chạy vì Docker daemon không khả dụng trong môi trường validation; không
được suy ra PASS cho các hạng mục này từ unit test.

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
3. **Chuẩn hóa Modal & Trợ năng bàn phím (`dialog.jsx`, `dialog.test.jsx`, `AdminMoviesPage.jsx`, `AdminShowtimesPage.jsx`, `AdminPricesPage.jsx`, `MovieDetailPage.jsx`, `AdminCinemaPages.jsx`):** Thống nhất shared component `<Dialog>` (`@/components/ui/dialog`) trên nền **`@radix-ui/react-dialog`** theo phiên bản đã merge ở `main` (#79 / `ADR-015`), giữ nguyên API `open`/`onClose` và khung cuộn an toàn trên mobile `360px` (`w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto`, loại bỏ `max-h-[90vh]` dư ở modal phim/suất chiếu), bổ sung `<DialogDescription>` cho cả 5 modal Role B (bao gồm cảnh báo xóa phim ở `AdminMoviesPage`) để liên kết `aria-describedby` và tránh cảnh báo Radix, giữ `p-4 pr-12` + `break-words` trên Trailer modal để tên phim dài không đè nút đóng ở `360px`, hỗ trợ đầy đủ **initial focus**, **focus trap** (`Tab`/`Shift+Tab`, bỏ qua phần tử ẩn/`tabIndex=-1`), **focus restoration** khi đóng (kể cả fallback khi trigger bị unmount), phím `Escape` (không tự đóng khi thiếu `onClose`) và nút đóng `type="button"` có `aria-label`. Đã kiểm thử tự động trong `frontend/src/components/dialog.test.jsx`, `admin.test.jsx`, `movies.test.jsx`, `router.integration.test.jsx`, `search.keyboard.test.jsx` (**79/79 frontend tests PASS** tại PR #81; mở rộng lên **106/106 PASS** trên nhánh PR #83 sau đồng bộ `main` `b99d852` & bổ sung test hồi quy a11y/tương phản B-08) và kiểm tra trình duyệt Chrome thật ở viewport `360px`/`768px`/`1280px` trên cả 6 modal Role B/Role A.
4. **Liên kết Label, Validation, Focus Ring, Combobox, Timezone & Tương phản WCAG AA (`PublicLayout.jsx`, `DashboardLayout.jsx`, `MovieSearchBar.jsx`, `MovieBadges.jsx`, `Admin*.jsx`, `HomePage.jsx`, `format.js`, `vietnam-time.js`):**
   - Thêm skip-to-main link (`#main-content`), `aria-label` cho ô tìm kiếm nhanh và sửa heading footer từ `<h4>` sang `<h2>` đúng thứ tự phân cấp.
   - Bổ sung `role="combobox"`, `aria-controls` (chỉ gắn khi `results.length > 0` để tránh trỏ tới `#movie-search-listbox` không tồn tại ở trạng thái rỗng/lỗi), `aria-activedescendant`, điều hướng `ArrowUp`/`ArrowDown`/`Enter`/`Escape` và trạng thái lỗi `role="alert"` khi autocomplete gặp lỗi mạng cho `MovieSearchBar`; đồng bộ tìm kiếm BE (`movie.repository.js`) theo `title`/`genre`/`director`/`cast` và chuẩn hóa lọc/nhập/hiển thị ngày giờ theo `Asia/Ho_Chi_Minh` (`ADR-014`: `vietnamLocalInputToIso` ở `AdminShowtimesPage` và xác thực ngày lịch thực `isValidCalendarDate` ở Movie/Showtime/Report APIs để trả `400 VALIDATION_ERROR` cho ngày không tồn tại như `2026-02-30`, `2026-99-99`); thêm `role="tablist"`/`role="tab"`/`aria-selected` cho tab báo cáo ở `AdminReportsPage` và gỡ ký tự backtick thô trên mô tả `AdminPricesPage`.
   - Gắn đầy đủ `htmlFor`/`id`, `aria-invalid`, thông báo lỗi inline cạnh trường nhập (bao gồm `releaseDate` ở `AdminMoviesPage` và validation đầy đủ trước submit ở `AdminShowtimesPage`) cùng `focus:ring-2` / `focus-visible` ring (kể cả nút drawer mobile trong `DashboardLayout`).
   - Nâng tương phản màu đạt **WCAG AA (`>= 4.5:1`)**: nút `Đặt Vé` / `Xem Lịch Chiếu` (`bg-blue-700 text-white`), huy hiệu độ tuổi (`-700`), giá suất chiếu (`text-emerald-700`), tỷ lệ lấp đầy (`text-emerald-700`/`text-blue-700`/`text-amber-700`), dấu `*` bắt buộc (`text-rose-600`), văn bản phụ ở footer (`text-slate-300` trên nền tối) và thay `text-slate-400` trên nền sáng bằng `text-slate-600` tại các trang/bảng/KPI Role B.
5. **Xử lý Error State & Metadata (`HomePage.jsx`, `frontend/index.html`):** Hiển thị shared `<ErrorState onRetry={...} />` khi `getMovies` ở trang chủ lỗi thay vì hiển thị nhầm trạng thái rỗng; bổ sung `<meta name="description">` chuẩn SEO và inline SVG favicon loại bỏ lỗi console `404 favicon.ico`.

### 4.2. Ma Trận Kiểm Thử Responsive & Bằng Chứng Ảnh (`360px` – `768px` – `1280px`)

*(Kiểm tra đầy đủ cả 3 viewport `360px`, `768px`, `1280px` cho cả trang khách hàng lẫn 4 trang quản trị + modal đang mở ở `360px` — toàn bộ **22 ảnh** đã chụp lại trên bản tích hợp `main` `b99d852` + các chỉnh sửa a11y/tương phản trên PR #83, kết nối PostgreSQL + đăng nhập Admin thật qua `AuthProvider`, đạt `scrollWidth <= innerWidth`, không tràn ngang, tải đủ poster và `0` cảnh báo lỗi).*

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

Đo thực tế trên bản production preview (`vite preview` kết nối PostgreSQL backend thật tại `http://127.0.0.1:4173/`) bằng **Lighthouse 13.6.0 (`--preset=desktop`)** — báo cáo JSON gốc ban đầu lưu tại `docs/evidence/B-08/lighthouse-home-desktop.json` và bản đo lại sau đồng bộ `main` (`d33916d`, gồm `#79`/`#80`/`#87`/`#89`/`#90` và D-06 `#69`; chưa bao gồm PR `#85` hợp nhất sau đó) lưu tại `docs/evidence/B-08/lighthouse-home-integrated.json` (**0 lỗi console**, đã hết 404 `favicon.ico`):

| Hạng mục / Chỉ số | Kết quả thực tế | Mục tiêu | Đánh giá |
| --- | :---: | :---: | :---: |
| **Performance** | **100 / 100** | $\ge 80$ | **PASS** |
| **Accessibility** | **100 / 100** (0 lỗi automated audit) | WCAG AA *(automated check)* | **PASS** *(phạm vi automated audit)* |
| **Best Practices** | **100 / 100** | — | **PASS** |
| **SEO** | **92 / 100** | — | **PASS** |
| First Contentful Paint (FCP) | **0.3 s** | — | Tốt |
| Largest Contentful Paint (LCP) | **0.3 s** | — | Tốt |
| Total Blocking Time (TBT) | **30 ms** | — | Tốt |
| Cumulative Layout Shift (CLS) | **0** | $\le 0.1$ | Tốt |
| Speed Index (SI) | **0.8 s** | — | Tốt |

**Đo lại sau tích hợp `main` (#79) & hoàn thiện 5 modal Role B:** Lighthouse 13.6.0, desktop preset trên production preview kết nối backend PostgreSQL sandbox (`http://127.0.0.1:4173/`, một mẫu khi CPU rảnh): Performance **100/100**, Accessibility **100/100** *(automated audit)*, Best Practices **100/100**, SEO **92/100**, FCP `0.3 s`, LCP `0.3 s`, TBT `30 ms`, CLS `0`, SI `0.8 s`, **0 console errors**. Kết quả không đại diện đo tải hoặc môi trường production; riêng điểm Lighthouse Accessibility 100/100 chỉ phản ánh kiểm tra tự động (automated audit) trên trang/môi trường đã đo, không tự chứng minh toàn bộ hệ thống đạt chuẩn WCAG AA. Báo cáo thô: [lighthouse-home-integrated.json](evidence/B-08/lighthouse-home-integrated.json). Đã kiểm thử Browser QA thật (PostgreSQL + Express + SMTP capture local): tạo/sửa/xóa phim, tạo/trùng lịch `409`/mở bán suất chiếu, cập nhật bảng giá, báo cáo, RBAC `ProtectedRoute`, `Tab`/`Shift+Tab`/`Escape`/trả focus trên đủ 6 modal ở `360px` (gồm Trailer tên dài không đè nút đóng), và tra cứu vé OTP D-06 + huỷ phiên khi reload (`F5`). *(Lưu ý hành vi auth hiện tại của Role A trên `main`: reload `F5` trên `/admin/*` xóa `accessToken` trong bộ nhớ và chuyển về `/login`; sau khi đăng nhập lại, dữ liệu ghi xuống PostgreSQL hiển thị đầy đủ).*

---

## 5. Tổng Kết Nghiệm Thu Test Suites & Coverage Role B (B-09 / Issue #23)

Trong phạm vi hoàn tất tài liệu và nghiệm thu module của Issue #23 — đã đồng bộ với `main` tại commit `b99d852` (sau khi hợp nhất `#81` `B-08`, `#80`/`#87` `A-06`, `#82`/`#90` `C-01`, `#89` `A-04`, `#79`, `#92` `C-02`, `#85` `D-06`), toàn bộ bộ kiểm thử tự động đã được chạy lại và lưu log thực tế tại `docs/evidence/B-09/` *(các log backend/integration & latency chạy trên `b99d852`, riêng `frontend-tests.txt` và toàn bộ 22 ảnh chụp responsive tại `docs/evidence/B-08/` chạy/chụp lại trên `b99d852 + các chỉnh sửa a11y/tương phản trên PR #83`, báo cáo Lighthouse JSON `B-08` tại Mục 4 giữ tại mốc tích hợp `d33916d`; Issue `#23` vẫn giữ trạng thái `In progress` cho tới khi các hạng mục liên module `A-07`, `C-03`..`C-07` và nghiệm thu cuối `S-03`/`S-04`/`S-05` hoàn tất)*:

### 5.1. Backend Test Suites (`160 / 160` Vitest PASS + `16 / 16` PostgreSQL Integration PASS)

- **Role B — Vitest (`80` tests, log tại `docs/evidence/B-09/backend-tests-and-coverage.txt`):**
  1. `tests/movie.test.js` (`37` tests) – CRUD phim, tìm kiếm autocomplete (`title`/`genre`/`director`/`cast`), bộ lọc rạp/ngày/trạng thái, kiểm tra ngày lịch hợp lệ (`400 VALIDATION_ERROR`), phân trang, timezone `Asia/Ho_Chi_Minh`, bảo vệ JWT/RBAC (`401`/`403`) cho thao tác Admin.
  2. `tests/showtime.test.js` (`27` tests) – Quản lý suất chiếu, chống trùng lịch `+15p` (`409 SHOWTIME_OVERLAP`), chuyển trạng thái chặt (`422 INVALID_STATUS_TRANSITION`), chặn đổi phòng khi không ở `draft`/đã có ghế (`409 ROOM_CHANGE_NOT_ALLOWED`), bảng giá 3 loại ghế, kiểm tra phạm vi cụm rạp Manager (`403`), xác thực ngày lịch và khung giờ `Asia/Ho_Chi_Minh`.
  3. `tests/report.test.js` (`16` tests) – Báo cáo doanh thu & tỷ lệ lấp đầy, từ chối đơn chưa thanh toán, phân quyền JWT/RBAC rạp (`Admin` vs `Manager`), xác thực ngày lịch `fromDate`/`toDate` theo `Asia/Ho_Chi_Minh`.
- **Các module khác trên `main` (`b99d852`) — Vitest (`80` tests):**
  - `tests/health.test.js` (`5`), `tests/auth.service.test.js` (`5`), `tests/auth.controller.test.js` (`7`), `tests/auth.routes.test.js` (`8`), `tests/auth.security.test.js` (`13`), `tests/auth.cookie.test.js` (`6`), `tests/auth.refresh.test.js` (`5`), `tests/cinema.test.js` (`11`), `tests/user.profile.test.js` (`2`), `tests/email.sender.test.js` (`2`), `tests/ticket.contract.test.js` (`8`), `tests/ticket.issuance.test.js` (`2`), `tests/ticket.lookup.test.js` (`6`).
- **PostgreSQL Integration Tests trên `cinema_test` (`15 / 15` `test:integration` + `1 / 1` `test:d06:integration` = `16 / 16` PASS, log tại `docs/evidence/B-09/backend-integration.txt`):**
  - `tests/integration/showtime.concurrency-check.mjs` (`1` test, Role B) – xác minh khóa hàng `SELECT ... FOR UPDATE` chống trùng lịch đồng thời, luồng trạng thái chặt và bảo vệ ghế `sold`/`held` khi đổi phòng trên PostgreSQL thật.
  - Role A: `auth.db-check.mjs` (`1`), `auth.rollback-check.mjs` (`1`), `auth.security-check.mjs` (`1`), `cinema.db-check.mjs` (`1`).
  - Role C: `booking.constraints-check.mjs` (`1`), `cancellation.intent-check.mjs` (`1`).
  - Role D: `ticket.db-check.mjs` (`1`), `ticket.issuance-check.mjs` (`7`), `ticket.lookup-check.mjs` (`1`, đã bao gồm các kiểm tra rate-limit/bảo mật của PR `#85` tại `b99d852`).

### 5.2. Frontend Test Suites (`106 / 106` Vitest PASS trên `main` `b99d852` + các chỉnh sửa a11y PR #83)

Log thực tế và kết quả `npm run build` lưu tại `docs/evidence/B-09/frontend-tests.txt`:

1. **Role B & Shared Layout/Router/Dialog (`60` tests):** `src/lib/format.test.js` (`3`), `src/layouts/layouts.test.js` (`4`), `src/features/movies/movies.test.jsx` (`18`), `src/features/movies/search.keyboard.test.jsx` (`3`), `src/features/admin/admin.test.jsx` (`25`), `src/components/dialog.test.jsx` (`6`), `src/app/router.integration.test.jsx` (`1`).
2. **Role A & Shared AppProviders (`22` tests):** `src/app/AppProviders.test.jsx` (`2`), `src/components/design-system.test.jsx` (`4`), `src/features/auth/auth.api.test.js` (`2`), `src/features/auth/auth.session.test.jsx` (`2`), `src/features/auth/auth.cookie-session.test.jsx` (`2`), `src/features/auth/auth.ui.test.jsx` (`5`), `src/features/cinema/cinema.api.test.js` (`2`), `src/features/cinema/cinema.ui.test.jsx` (`3`).
3. **Role C (`18` tests):** `src/features/booking/SeatMap.test.jsx` (`18`).
4. **Role D (`6` tests):** `src/features/tickets/ticket.api.test.js` (`3`), `src/features/tickets/ticket.routes.test.jsx` (`3`).

---

## 6. Kết Quả Đo Độ Phủ Mã Nguồn & Hiệu Năng API Thực Tế (B-09 / Issue #23)

### 6.1. Độ Phủ Mã Nguồn Backend (Code Coverage Target $\ge 60\%$)

Đo thực tế trên `main` (`b99d852`) tại `backend/` bằng `@vitest/coverage-v8` (đã khai báo trong `backend/package.json` và `backend/package-lock.json` để tái lập trực tiếp từ clean checkout với `cd backend && npm ci && npm run test:coverage`, tương đương `vitest run --coverage --coverage.provider=v8 --coverage.include="src/**/*.js" --coverage.exclude="src/server.js"`), log đầy đủ tại `docs/evidence/B-09/backend-tests-and-coverage.txt`:

| Phạm vi / Module | Statements | Branches | Functions | Lines | Đánh giá (Target $\ge 60\%$) |
| --- | ---: | ---: | ---: | ---: | --- |
| **`src/modules/movie` (Role B)** | **84.26%** | **76.08%** | **84.37%** | **85.08%** | **Đạt ($\ge 60\%$ cả 4 chỉ số)** |
| **`src/modules/report` (Role B)** | **81.70%** | 55.44% | **82.60%** | **83.33%** | **Đạt Stmts/Funcs/Lines** (`Branches 55.44% < 60%`) |
| **`src/modules/showtime` (Role B)** | **64.85%** | 56.29% | **62.06%** | **65.68%** | **Đạt Stmts/Funcs/Lines** (`Branches 56.29% < 60%`) |
| **`src/middleware/auth.middleware.js` (RBAC)** | **81.25%** | **75.75%** | **100.00%** | **83.33%** | **Đạt ($\ge 60\%$ cả 4 chỉ số)** |
| **`src/utils/vietnam-time.js` (UTC+7)** | **91.66%** | **85.71%** | **100.00%** | **100.00%** | **Đạt ($\ge 60\%$ cả 4 chỉ số)** |
| **Toàn bộ Backend (`All files`)** | **60.36%** | 50.65% | **60.49%** | **62.04%** | **Đạt Stmts/Funcs/Lines (`>= 60%`)**; **`Branches 50.65% < 60%`** (các module của Role khác chưa có đủ unit test nhánh) |

*(Lưu ý kỹ thuật: các file `*.repository.js` chỉ được phủ một phần trong Vitest unit test vì phần lớn unit test mock repository để cô lập tầng service/controller; riêng `showtime.repository.js` được kiểm chứng đầy đủ trên PostgreSQL thật trong `tests/integration/showtime.concurrency-check.mjs`).*

### 6.2. Đo Thời Gian Phản Hồi API Danh Sách Phim (Target $< 200\text{ ms}$) & Tổng Hợp B-09

- **Latency `GET /api/v1/movies?page=1&limit=10` (`main` `b99d852`, log tại `docs/evidence/B-09/movie-api-latency.txt`):**
  - `min`: **2.55 ms** · `avg`: **3.71 ms** · `p95`: **6.11 ms** · `max`: **8.75 ms** (đạt mục tiêu **$< 200\text{ ms}$** theo `docs/requirements.md` §7.3).
  - *Phạm vi đo:* `20` request tuần tự từ một client nội bộ (`127.0.0.1`) tới Express + PostgreSQL 17 `cinema_dev` trên máy phát triển (sau 1 lượt warmup); **không** phải kết quả load testing đồng thời hay hiệu năng môi trường cloud production.
- **Hiệu năng & Trợ năng Frontend (`B-08` / PR #81 — Lighthouse đo trên `main` `d33916d`, 22 ảnh responsive & build kiểm chứng lại trên `b99d852 + cập nhật a11y PR #83`):** Lighthouse 13.6.0 Desktop (`docs/evidence/B-08/lighthouse-home-integrated.json`) đạt **Performance 100/100** ($\ge 80$), **Accessibility 100/100** *(kết quả automated audit trên trang/môi trường đã đo, không tự chứng minh toàn bộ hệ thống đạt chuẩn WCAG AA)*, **Best Practices 100/100**, **SEO 92/100**, **CLS 0** kèm **22 ảnh responsive** tại `docs/evidence/B-08/`; `vite build` mới nhất giữ chunk JS chính `index-Co8hNuUu.js` ở **344.79 kB (`107.36 kB` gzip $\le 250\text{ KB}$)**.
- **Tổng hợp PR/commits, bài học kỹ thuật, nội dung thuyết minh vấn đáp & các mục liên module còn chờ (`A-07`, `C-03`..`C-07`):** Xem chi tiết tại `docs/evidence/B-09/README.md`.

## 7. S-03 – Core Modules Integration Verification

**Integration PR:** #63  
**Main commit:** `d2f11b3`

Các module Authentication, Shared Design System, Movie, Showtime, Pricing và Reports đã được tích hợp vào `main`.

GitHub Actions CI và Docker Compose Smoke Test tại PR #63 đã chạy thành công.

Kết quả kiểm thử chi tiết được lưu tại:

`docs/evidence/S-03/README.md`

Các file log, ảnh chụp và kết quả test nằm trong `docs/evidence/S-03/`.

**Cập nhật Role A (2026-12-04, `main` `4571037`):** Cinema/Room/Seat, RBAC và phạm vi rạp đã được tích hợp. Luồng Admin tạo Cinema, Room, Seat, Movie, Showtime kèm giá, rồi Guest xem, kèm kiểm tra 401/403 và phạm vi Manager, được kiểm bởi `backend/tests/integration/s03.core-flow-check.mjs` (PostgreSQL integration 41/41). Chi tiết và giới hạn: `docs/evidence/S-03/role-a/README.md`.

**Phần chưa hoàn thiện:** Booking/Payment integration và các chức năng Ticket/Check-in (thuộc S-04), nghiệm thu OpenAPI từng endpoint, kiểm thử trên cloud.

**Truy vết #45 theo review #182.** Log local ở `3ba43d4`; các job sau merge ở `8d57521`; audit responsive chạy trên source `478e8cb`; `559d054` chỉ thêm docs/evidence. Review #182 ghi [D10 E2E 16 PASS không skip/retry, 5 flows](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229), [B11 93/93, Lighthouse performance 100](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258), [D13 77 operations](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934). Role D xác minh D10, D13 và PG CI; B11 theo review Role B. Người cập nhật tài liệu chưa tự đọc log CI; không gán kết quả cho HEAD PR. Bằng chứng local: [S-03 Role A](evidence/S-03/role-a/README.md).

**Bảng hiện hành: sáu AC #45** (kết quả CI theo review, chưa tự đọc log CI; không suy ra CI trên HEAD `b8f392d`).

| AC #45 | Test / log / commit / SHA / CI job | Owner | Trạng thái |
| --- | --- | --- | --- |
| Auth hoạt động | `backend/tests/integration/auth.db-check.mjs`, `e2e/tests/auth.spec.js:4-71`; [PG local 197/197](evidence/S-03/role-a/integration-3ba43d4.txt) `3ba43d4`; [D10](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) `8d57521`; reset UI `e2e/tests/integrated/customer.spec.js:38-99`, [QA #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185) `1a89522`, [job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606), theo review D. Ba commit tương ứng tại nhánh này `c35b758`, `7b36f87`, `b8f392d`. | A/D | Có evidence theo phạm vi; CI HEAD và nghiệm thu chung chưa xác minh. |
| Admin quản lý dữ liệu nền tảng | `backend/tests/integration/s03.core-flow-check.mjs:65-105` và [PG local](evidence/S-03/role-a/integration-3ba43d4.txt) `3ba43d4`; `e2e/tests/integrated/admin.spec.js:6-33`, D10 `8d57521` ở trên. | A/B/D | Có evidence tạo Cinema/Room/Seat, Movie, Showtime/Price; chưa nghiệm thu toàn bộ quản lý. |
| Guest xem phim/suất chiếu | `e2e/tests/integrated/booking.spec.js:6-15,27-46`, `e2e/fixtures/business.js:55-86`; D10 `8d57521` ở trên. `backend/tests/integration/movie.filter-check.mjs:78-124` và `backend/tests/showtime.test.js:757-762` kiểm ca âm theo mô tả bên dưới. | A/B/D | E2E-04 chứng minh happy-path Guest thấy và chọn đúng suất mới qua UI; ca âm loại suất sai ngày/rạp hợp lệ chưa xác minh. |
| Không lỗi FK/schema khi tích hợp | `backend/tests/integration/s03.core-flow-check.mjs:89-126,144-146`; [PG local 197/197](evidence/S-03/role-a/integration-3ba43d4.txt), [migration](evidence/S-03/role-a/migrations-3ba43d4.txt), [seed](evidence/S-03/role-a/seed-3ba43d4.txt) tại `3ba43d4`; [PG CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520807280) `8d57521` theo review D. | A/B | Có kiểm FK trong phạm vi test; chưa chứng minh toàn bộ schema hay HEAD. Role B đã ký scope catalog/FK theo review D. |
| Các endpoints có OpenAPI | `docs/openapi.yaml`; [D13 contract-coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934), 77 operations `8d57521` theo review D. | D/A | Có evidence coverage ở SHA CI; chưa đối chiếu từng endpoint hoặc nghiệm thu HEAD. |
| Integration tests đạt | [PG local 197/197](evidence/S-03/role-a/integration-3ba43d4.txt) `3ba43d4`; [D10 16 PASS, 5 flows](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) `8d57521` theo review D. | A/B/D | Có kết quả cho source đã chạy; CI trên HEAD và nghiệm thu toàn #45 chưa xác minh. |

Guest E2E-04 tạo suất qua Admin UI rồi dùng context Guest riêng; fixture tìm đúng ID qua API, mở `/movies?search=`, chọn phim, tab Ngày mai, rạp và suất đúng ID. PG `movie.filter-check.mjs:114-124` loại phim chỉ có suất draft/started khi lọc rạp/ngày; `b10.catalog-report-check.mjs:258-268,275-277` loại draft và phim không khớp khung giờ; API `showtime.test.js:757-762` từ chối ngày không hợp lệ. Các ca này không chứng minh loại suất thuộc ngày hoặc rạp hợp lệ khác trên UI.

Reset HTTP qua Core/Notification/Mailpit: `backend/scripts/d11-public-auth-qa.mjs:166-189`, được gọi tại `backend/scripts/d12-restricted-compose-qa.mjs:234-238`; [D12 job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949876/job/153520807575) `8d57521` theo review D. UI QA #185 lấy URL từ email và mở bằng `page.goto`, kiểm xóa fragment, reset, reuse và login; không bấm link trong ứng dụng email. Chưa tự đọc log CI.

Responsive: [run3/run4](evidence/S-03/role-a/responsive/README.md) đều 60/60 FAIL theo phép đo hộp, không tương đương 60 vi phạm WCAG. Frontend HEAD `b8f392d` giống `f5be09a` (`git diff f5be09a HEAD -- frontend` rỗng), nên run4 áp dụng cho source hiện tại; run4 chạy local trên cây khi đó chưa commit, không phải CI. Target A đo cao 24px; PublicLayout/DashboardLayout/DashboardPage cần phối hợp B. Sidebar khi mở, focus/keyboard, spacing/label và cuộn nội bộ bảng phim 360 chưa kiểm đầy đủ — owner A/B. [B11](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) 93/93 và Lighthouse performance 100 theo review B tại `8d57521`, không chứng minh WCAG toàn trang.

Bàn giao chưa hoàn tất: GitHub Project, link bug/issue và PR body chưa cập nhật hoặc chưa xác minh — owner A/B; chưa tạo issue, chờ quyết định người dùng. Theo review D, B đã ký phần catalog/FK/RBAC; sign-off tổng thể A/B/D chưa có — owner A/B/D. Staging HTTPS chưa xác minh — owner D. Giữ #45 OPEN; không dùng `Closes #45` khi chưa đủ nghiệm thu.

S-03 chỉ được đánh dấu Done khi toàn bộ Acceptance Criteria trong Issue #45 được nghiệm thu.

---

## 8. S-05 – Role A: Object-level authorization (IDOR)

**Issue:** #47 | **Test:** `backend/tests/integration/s05.idor-check.mjs` (PostgreSQL, fixture trong transaction rồi rollback)

Phạm vi trên `main` `4571037`. Danh tính và phạm vi rạp của người gọi chỉ lấy từ token đã xác thực cùng database, không lấy từ id do người gọi gửi lên.

| Kịch bản | Kỳ vọng |
| --- | --- |
| `GET /users/me` kèm `?id`, `?userId`, `X-User-Id`, `X-User-Role`, `X-Cinema-Id` của người khác | Vẫn trả hồ sơ của chủ token, role từ database; không lộ `password_hash` |
| Token có role cao hơn role trong database (giả admin hoặc manager) | 401 (middleware so role với database ở mỗi request) |
| Token của user không còn tồn tại | 401 |
| Manager, Staff, Customer sửa hoặc xóa Cinema/Room/Seat, kể cả của chính rạp được phân công | 403 và dữ liệu không đổi |
| Manager sửa Showtime hoặc xem Report của rạp khác, kể cả khi viết hoa UUID | 403 và dữ liệu không đổi |
| Manager chuyển Showtime của mình sang phòng của rạp khác | 403, `room_id` không đổi |

Kiểm tra độ nhạy của test: tạm bỏ quyền admin của `PATCH /rooms/:id` thì test fail ở case Manager; đã khôi phục file. Kết quả: PostgreSQL integration 41/41, backend unit 246/246, lint đạt.

Chạy lại ngày 2026-12-06 sau khi gộp `main` `b0d033c` (Role A tự chạy, chưa có reviewer chạy lại): backend lint sạch, unit 302/302, `npm run test:integration` trên PostgreSQL 17 tạm 100/100 đạt (có biến môi trường như CI). Lần gộp này không thêm kiểm tra IDOR cho route Booking/Payment mới trên `main` (xem "Chưa thuộc phạm vi").

**Chưa thuộc phạm vi:** quyền sở hữu Booking/Ticket của Customer (route chưa có trên `main`, thuộc S-04); giới hạn tốc độ, CORS, kiểm tra Origin ở #98; HMAC ở #104.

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

## C-08: Booking management, ownership and cinema scope

Chạy targeted backend suite:

```bash
cd backend
npm test -- --run tests/booking.history.test.js
```

Ma trận tối thiểu:

| Nhóm | Trường hợp | Kết quả |
| --- | --- | --- |
| Customer | History có dữ liệu/rỗng; detail booking của mình | `200`; response không có owner ID/PII |
| Ownership | Customer đọc reference của người khác | `404 BOOKING_NOT_FOUND` |
| Authentication | Guest gọi history/detail/admin list | `401` |
| Role | Staff/Customer gọi admin list | `403 FORBIDDEN_ROLE` |
| Cinema scope | Manager xem đúng scope / không truyền filter | Chỉ `cinemaIds` live; tổng hợp cho tất cả scope |
| Cinema scope | Manager truyền rạp ngoài scope | `403 FORBIDDEN_CINEMA_SCOPE` |
| Validation | limit > 100, sort ngoài allowlist, ngày đảo ngược | `400 VALIDATION_ERROR` |
| State | Payment succeeded nhưng confirmation chưa hoàn tất | `booking.status` không bị suy ra thành confirmed |
| Snapshots | Giá seat/combo | Trả `unit_price_vnd` đã lưu, không tính lại từ catalog |
| DTO | Payment/Ticket state | Chỉ status/count; không lộ payment reference, idempotency key hoặc ticket credentials |

Regression liên quan: chạy booking creation/hold, Auth/RBAC, Payment confirmation và Report suites trong full backend CI. A-11/B-10 dùng OpenAPI và client thật; authorization phải được kiểm chứng ở server, không thay bằng frontend filtering.

## C-05: Booking creation and server-side total calculation

Chạy integration test với `TEST_DATABASE_URL` trỏ tới database PostgreSQL riêng tên `cinema_test`:

```bash
node --test tests/integration/booking.creation-check.mjs
```

Test kiểm chứng:

- Guest và Customer đều tạo booking đúng owner/contact;
- `GET /api/v1/products` trả catalog theo contract;
- request gửi `totalAmountVnd` bị từ chối;
- đơn giá client, giá âm, tổng vượt phạm vi số nguyên và giá/sản phẩm không tồn tại bị từ chối;
- tổng tiền được tính từ `prices` và `products`;
- `booking_seats.unit_price_vnd` và `booking_items.unit_price_vnd` lưu snapshot không đổi khi giá thay đổi;
- reference code của hai booking không trùng.

## C-04: PostgreSQL seat-hold concurrency

Chạy với `TEST_DATABASE_URL` trỏ tới database riêng tên chính xác `cinema_test`:

```bash
node --test tests/integration/booking.hold-check.mjs
```

Test dùng nhiều kết nối PostgreSQL và HTTP request để kiểm tra:

- hai request đồng thời giữ cùng ghế chỉ có một request `201`, request còn lại `409`;
- multi-seat rollback toàn bộ khi một ghế đã `held` hoặc `sold`;
- GET SeatMap chỉ đọc; hold hết hạn được dọn khi tạo hold mới và Booking cũ sang `expired` khi không còn hold;
- chỉ đúng Customer hoặc guest capability sở hữu booking mới được giải phóng hold;
- replay đồng thời cùng `Idempotency-Key`, xung đột payload và hold hết hạn một phần;
- cleanup khóa Booking trước ghế để tương thích với hủy/confirm;
- chỉ giữ ghế đúng phòng khi suất `on_sale` và chưa đến giờ chiếu, kể cả khi chờ khóa;
- lỗi combo/product hoặc lỗi phát hành guest token sau khi ghi đều rollback Booking và thay đổi seat.
- JWT Customer được đối chiếu live với user và refresh session; account/role/session stale bị từ chối;
- JWT Customer được đối chiếu live với user và authorization version theo A-07; token stale bị từ chối;
- Cùng guest email không được vượt 20 ghế đang giữ; check không phân biệt chữ hoa/thường và các hold hết hạn không tiêu quota;
- Guest capability không thể hủy Customer booking và token sai booking/signature/scope/hết hạn bị từ chối;
- duplicate product, giá âm và tổng tiền overflow trả lỗi nghiệp vụ thay vì `500`;
- snapshot booking thấy đúng giá đã commit khi chờ price lock, và rollback nếu tổng tiền không hợp lệ.
- release/replay sau hết hạn giữ nguyên trạng thái persisted cho đến cleanup thành công; invalid guest capability và Bearer không giải phóng hold;
- price update đồng thời và booking tuần tự hóa khi chụp giá; product trùng, giá âm và tổng vượt giới hạn bị từ chối.

Suite A-08 `tests/integration/a08.security-check.mjs` được chạy trong
`npm run test:integration` để bảo toàn strict Bearer parsing, secret redaction,
parameterized data handling và stored-XSS response safety sau khi đồng bộ Auth.

Kết quả chạy local trên candidate sau merge, liên kết CI lịch sử và giới hạn kiểm chứng:
[evidence C-04](evidence/C-04/README.md). Cần chạy lại CI và xin review trên commit
được push; kết quả local không thay thế nghiệm thu PR.


---

## 8. A-08 – Kiểm Thử Bảo Mật Auth (Issue #13)

### 8.1. Ma trận phân quyền (theo route hiện tại)

`✓` được phép; `✓*` chỉ trong rạp đang được phân công; `—` bị từ chối (401 với Guest, 403 `FORBIDDEN_ROLE` với vai trò khác).

| Nhóm endpoint | Guest | Customer | Staff | Manager | Admin |
| --- | --- | --- | --- | --- | --- |
| GET catalog: cinemas, rooms, seats, movies, showtimes, prices | ✓ | ✓ | ✓ | ✓ | ✓ |
| Auth: register, verify-email, login, refresh, logout | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST `/tickets/lookup/*` (xác minh OTP) | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET `/users/me` | — | ✓ | ✓ | ✓ | ✓ |
| `/admin/users` (đọc, tạo Staff, đổi quyền) | — | — | — | — | ✓ |
| Ghi cinemas, rooms, seats, movies | — | — | — | — | ✓ |
| Ghi showtimes, prices | — | — | — | ✓* | ✓ |
| GET `/reports/*` | — | — | — | ✓* | ✓ |
| Check-in, eligible showtimes, attendees | — | — | ✓* | ✓* | — |

Login, refresh và logout còn yêu cầu `Origin` khớp chính xác `FRONTEND_ORIGIN`. GET `/showtimes/:id/seats` (C-03) là endpoint công khai như catalog. Booking (`/bookings`, C-04) chưa merge vào `main` nên không nằm trong ma trận.

### 8.2. Trường hợp IDOR và leo thang quyền

| Tình huống | Kết quả mong đợi | Test |
| --- | --- | --- |
| Manager gửi `cinemaId`/`X-Cinema-Id`/claim JWT của rạp khác | 403 | `a07.rbac-check.mjs`, `a07.scope-check.mjs` |
| Staff/Manager thao tác vé hoặc audience ngoài phân công | 403 `FORBIDDEN_CINEMA_SCOPE` | `ticket.checkin-check.mjs` |
| Thu hồi phân công khi access token còn hạn | Có hiệu lực ở request tiếp theo | `ticket.checkin-check.mjs` |
| Admin tự đổi quyền (kể cả UUID viết hoa); hạ Admin cuối cùng đồng thời | Bị từ chối, còn ít nhất một Admin | `a07.rbac-check.mjs` |
| Access token cũ sau khi đổi role rồi khôi phục role | 401 | `a07.rbac-check.mjs` |
| Refresh/logout với `X-Session-User` của tài khoản khác | 401, không thu hồi cookie của người khác | `auth.security-check.mjs`, `auth.cookie.test.js` |
| JWT sai chữ ký, hết hạn, sai claim | 401 | `auth.security.test.js` |
| Header `Authorization` sai dạng (`Bearer <token> extra`, `bearer <token>`, hai dấu cách, thiếu token) dù token hợp lệ | 401, không hạ xuống Guest | `auth.security.test.js` |
| Customer/Staff/Manager liệt kê hoặc sửa tài khoản khác qua `/admin/users` | 403 `FORBIDDEN_ROLE` | `admin-user.routes.test.js` |
| `/users/me` với token của người khác | Chỉ trả hồ sơ của chủ token, không có `password_hash` | `user.profile.test.js` |

### 8.3. Kiểm thử bổ sung

| File | Nội dung |
| --- | --- |
| `backend/tests/auth.validation.test.js` | Giới hạn email 254, mật khẩu 128 ký tự, mật khẩu yếu, kiểu dữ liệu sai |
| `backend/tests/auth.cors.test.js` | Chỉ `FRONTEND_ORIGIN` được cấp quyền CORS kèm credentials |
| `backend/tests/integration/a08.security-check.mjs` | Không lộ secret/hash, không liệt kê tài khoản qua login, SQL injection, stored XSS trả về dạng JSON |
| `frontend/src/features/cinema/cinema.ui.test.jsx` | Dữ liệu chứa HTML được hiển thị dạng text |
| `backend/tests/cinema.service.test.js` | `CinemaService` với repository giả: 404, 409 khi xóa rạp còn phòng hoặc bị tham chiếu, trùng tên phòng, thay sơ đồ ghế giữ nguyên khi lỗi, ánh xạ DTO |
| `backend/tests/cinema.test.js` | Controller Cinema: 404 rạp không tồn tại, 409 xóa rạp còn phòng, 400 ghế trùng vị trí |
| `backend/tests/admin-user.routes.test.js` | 400 UUID/role/`cinemaIds` sai; Admin tự đổi quyền (UUID viết hoa) bị 403; đổi role tăng `authorization_version` và thu hồi refresh session |

### 8.4. Kết quả chạy cục bộ

Đo sau khi đồng bộ `main` (gồm A-07 #91, C-03 #95):

- Backend: lint không có lỗi; 244/244 unit/contract test. PostgreSQL integration và D-06 integration: xem CI của PR #107.
- Frontend: lint đạt; 154/154 test.
- Độ phủ backend (`npm run test:coverage`, chỉ unit test, không tính integration): statements 62.85%, branches 51.86%, functions 62.53%, lines 65.26%, đạt mốc 60% ở mục 6.1. `modules/auth`: lines 84.57%; `middleware`: lines 86.66%; `modules/user`: lines 80.76%; `cinema.service.js`: lines 92.64%.
- `cinema.repository.js` chỉ được kiểm bằng PostgreSQL integration (`cinema.db-check.mjs`) nên độ phủ unit thấp. Frontend không có script `test:coverage`, chưa đo.

### 8.5. Rủi ro còn lại

- Chưa có rate limit cho login/register/verify-email trên nhánh này; PR `#98` đang bổ sung rate limit login.
- Mật khẩu trên 128 ký tự đã đăng ký trước khi thêm giới hạn sẽ không đăng nhập được; người dùng đó dùng chức năng đặt lại mật khẩu (#109) để đặt mật khẩu mới.
- Đặt lại mật khẩu (#109): email gửi nền không thử lại và không có hàng đợi; chưa gửi email xác nhận sau khi đổi; chưa chạy với SMTP thật.
- Đăng ký không còn lộ email đã tồn tại (#110): luôn trả `202` cùng nội dung. Còn lại: thời gian phản hồi giữa email mới và email đã có chưa được đo; đăng ký lại email chưa xác thực thay mật khẩu và vô hiệu mã cũ (tối đa 3 mã mỗi 15 phút mỗi email), còn tài khoản `staff`, `manager`, `admin` chưa xác thực không bị đổi qua đăng ký công khai.
- Access token chỉ bị thu hồi khi đổi role; logout không vô hiệu hóa access token đang còn hạn (tối đa 15 phút).
- Kiểm tra stored XSS chỉ bao phủ tên/địa chỉ rạp; đây không phải penetration test.
- Chưa kiểm chứng trên môi trường staging; Booking/Payment chưa được tích hợp.

## D-09 — Security verification

Run `npm run test:d09` and `npm run test:d09:integration` against a dedicated `cinema_test` database after migrations; the replay suite is also included in `test:integration`. Verify full regression and D-06 separately. See [D-09 security matrix](d09-security.md) and [evidence index](evidence/D-09/README.md). Local QA on 28/11/2026: 11/11 command groups PASS. See [QA report](evidence/D-09/01-local-qa-report.json). Final PR CI and real endpoint/cloud verification remain pending.

## D-09 V2 — Current verification (2026-12-04)

The current review candidate integrates main `457103764998ad9b32747b1a88afa608d3d72586`. The earlier verification sections are historical; this update supersedes their pending local-verification status.

Independent tested source tree: `14b5afa2681a244e61c6c119a0c5418763d657b1`. Targeted D-09 36/36, Auth/CORS/Helmet 26/26, clean migrations (12), durable replay 1/1, backend lint and OpenAPI validation passed. Full GitHub CI on the pushed candidate remains a separate verification gate.

Pinned C-06 compatibility tree: `ba045e0a0c26de4f3ed5f646940e6613679152b6` (PR #104 at `0def39cbcb7fc85447b174cffba9d78b39bd927e`). Actual signed Payment callback and simulator reconciliation 25/25 and cross-role unit tests 84/84 passed. The original combined Booking/Auth/Ticket/replay group was 20/30; C-04 passed 19/19 only after per-scenario app fixture isolation in a temporary copy. Default Booking quota 20/21 and D-08 policy checks 12/12 passed separately. The original failed runs are retained. No C-06 implementation is imported into the official candidate.

Public Auth remains fail-closed in production except the existing exact POST logout policy; D-08 Preview continues to block private and internal routes. Production ingress attribution, distributed rate limiting, actual payment provider acceptance and latest cross-PR runtime acceptance remain pending. No new cloud deployment or reviewer approval is claimed.

Evidence: [D-09 V2 verification](evidence/D-09/final-v2/README.md).

## D-09 V4 — final integration candidate

Main `92900f6` includes C-05/C-06. The full registered PostgreSQL suite, separate D-06 suite, all backend/frontend tests, correlation tests, migration upgrade, strict OpenAPI audit and Docker/D-08 smoke must pass on the exact staged V4 tree. Prior reports are historical. No V4 acceptance is claimed until evidence is collected and reviewed.


## D-09 V4 — verified local integration (2026-12-05)

The V4 local-verification gate above is complete on merge commit `595a63980beaf9c8844536892c80efa045812b91`, exact tree `0ffa377bdd96f202555ec3b8d3b29e30c7b2b857`. All 25 local QA groups passed. See [final integration evidence](evidence/D-09/final-integration/README.md) for results and limitations. Final HEAD CI, formal reviews and applicable cloud/deployment acceptance remain separate. Earlier reports are historical.
### A-10 — Danh sách cụm rạp công khai

- Mở `/cinemas` khi chưa đăng nhập và khi đăng nhập bằng tài khoản khách hàng, xem tên và địa chỉ rạp, rồi theo liên kết đến `/movies?cinemaId=<uuid>`.
- Tìm theo tên hoặc địa chỉ, kiểm tra việc cắt khoảng trắng và về trang đầu, xóa từ khóa và phân trang đến hai đầu danh sách.
- Kiểm tra trạng thái tải, lỗi và thử lại, danh sách trống, tìm kiếm không có kết quả và trang vượt phạm vi.
- Dùng Tab và Enter để tìm kiếm và truy cập liên kết. Kiểm tra văn bản chứa HTML hiển thị nguyên dạng, giao diện không có nút quản trị và tên hoặc địa chỉ dài xuống dòng ở chiều rộng 360 px.

Kết quả (local, trên `main` `4571037`, ngày 2026-12-05): frontend lint đạt; `npx vitest run` 170/170 (thêm 16 test, trước là 154); `npm run build` thành công. Kiểm tra độ nhạy: đổi tên tham số `cinemaId` của liên kết hoặc bỏ việc về trang 1 khi tìm kiếm thì test tương ứng fail, đã khôi phục. Chạy với backend và PostgreSQL 17 thật (14 rạp, 2 trang) bằng Chrome headless: 29/31 kiểm tra đạt ở lần chạy đầu. Một kiểm tra lỗi do script đếm trước khi danh sách tải xong (kiểm tra lại đúng cách: đạt, 9 thẻ). Một kiểm tra lỗi thật nằm ngoài A-10: ô lọc "Cụm rạp" ở `/movies` chỉ có 10 rạp đầu, nên rạp từ thứ 11 trở đi hiển thị "Tất cả rạp" (code của Role B, issue follow-up #115). Chi tiết, ảnh 360/768/1280 và giới hạn: [docs/evidence/A-10](evidence/A-10/README.md).

## A-09 registration review (#110)

Unverified re-register REPLACES password, older codes invalidated. The password change, invalidation, and new code are in one transaction. Verification takes the same user-row lock before reading codes. Verified accounts receive an account-exists notice and retain their credentials. An Admin creating Staff still receives a conflict for an existing account.

The same password hashing (bcrypt since #158) runs before the public registration paths diverge. Database queries, lock contention, and SMTP delivery still vary by path. End-to-end timing was not measured. The recipient budget counts committed verification code issuances, including the initial registration, and allows up to three per email per rolling 15 minutes alongside D-09's per-IP limit. At the recipient limit the API returns its usual 202 without issuing a code or changing the password.

Run `npm run lint && npx vitest run` from `backend`. Unit coverage exercises the recipient limit, password replacement, token invalidation, and HTTP 202 on SMTP failure with no committed state changes (503 remains only when SMTP is not configured, or for an Admin creating Staff). Against a migrated PostgreSQL `cinema_test`, run `node --test tests/integration/auth.db-check.mjs tests/integration/auth.rollback-check.mjs` with `TEST_DATABASE_URL` set. The integration check rejects the old code, verifies with the latest code, rejects the original password after verification, and confirms a verified account remains unchanged. `auth.rollback-check.mjs` also compares one SMTP outage across new, unverified, verified, quota-exhausted and Admin-created Staff accounts: all answer the same 202, the new account is rolled back and the others keep their password hash and token rows.

Role isolation: public `register` only replaces credentials of an unverified `customer`. For an unverified `staff`, `manager` or `admin` account created by an Admin, it changes no password or code, sends no email and still answers 202. Unit tests cover all three roles; `auth.db-check.mjs` covers them on PostgreSQL, plus the three-codes-per-15-minutes limit against real SQL (both call the service directly, because five HTTP registers from one IP reach D-09's rate limit).

### A-12 — Trang chia sẻ phim (SSR)

- Mở URL trực tiếp, tải lại, gửi HEAD và kiểm tra trang HTML tiếng Việt, thẻ Open Graph/Twitter, canonical, áp phích, thông tin công khai và liên kết đặt vé khi tắt JavaScript.
- Kiểm tra mã hóa ký tự trong nội dung và thuộc tính, URL áp phích không hợp lệ, xử lý mô tả trống, gộp khoảng trắng và cắt mô tả ở ranh giới ký tự Unicode.
- Kiểm tra UUID không hợp lệ, phim không tồn tại và lỗi dịch vụ trả HTML chung với `no-store`. Nhật ký lỗi không chứa ID phim, URL hoặc thông báo lỗi gốc.
- Kiểm tra Host giả mạo, cấu hình origin, Helmet, CSP, cache, proxy Vite và việc phản hồi không đặt cookie. Kiểm tra HTML 429/503 cùng `Retry-After` và `no-store`. Kiểm tra phim đã ngừng chiếu, ngày công chiếu kiểu `Date` và truy vấn phim không đọc suất chiếu.

### A-12 — Query key, loader, định dạng và schema

- Kiểm tra khóa truy vấn công khai và quản trị khác nhau với cùng tham số, cùng việc vô hiệu hóa cache công khai sau khi lưu rạp.
- Mở `/cinemas` với tham số trang và từ khóa, kiểm tra loader nạp cache để trang dùng lại kết quả mà không gửi thêm yêu cầu. Thử trang không hợp lệ và lỗi API có nút thử lại.
- Kiểm tra helper định dạng VND và ngày giờ Việt Nam, cùng nhãn truy cập “Đóng” của dialog.
- Đối chiếu schema frontend/backend cho email, mật khẩu, mã xác thực, trường bắt buộc và độ dài. Kiểm tra UUID tham số đường dẫn tại schema backend. Kiểm tra lỗi API xuất hiện cạnh trường tương ứng.
- Hủy hoặc xác nhận xóa rạp, xóa phòng và thay sơ đồ ghế hiện có. Kiểm tra yêu cầu API và việc trả focus về nút đã mở dialog khi hủy.

### A-13 — Flow 02 chạy trong unit test (không cần PostgreSQL)

`backend/tests/auth.flow02.test.js` dùng cơ sở dữ liệu giả trong bộ nhớ để kiểm tra các trường hợp lỗi của Flow 02 mà trước đây chỉ có script tích hợp: mã sai (tài khoản vẫn chưa xác thực, mã đúng vẫn dùng được), mã hết hạn, mã đã dùng, email lạ trả cùng `INVALID_CODE` như mã sai, mã của tài khoản này không xác thực tài khoản khác, đăng nhập bị từ chối đến khi xác thực email, sai mật khẩu và email lạ trả cùng `UNAUTHORIZED`, và tài khoản chưa xác thực không lộ ra khi sai mật khẩu.

Kết quả (local, Role A tự chạy, ngày 2026-12-06, trên `main` `b0d033c`): 8 test mới đạt. Kiểm tra độ nhạy: bỏ điều kiện hết hạn thì 1 test đỏ; đưa kiểm tra `EMAIL_NOT_VERIFIED` lên trước kiểm tra mật khẩu thì 1 test đỏ. Bỏ điều kiện `used: false` ở truy vấn mã **không** làm test đỏ vì bước cập nhật trong transaction (`where({ id, used: false })` phải trả 1 dòng) vẫn từ chối mã đã dùng; đây là lớp bảo vệ thứ hai, và lớp truy vấn đầu được phủ bởi script tích hợp. Không kiểm tra giới hạn tốc độ hay gửi email thật.

### A-13 — Kiểm tra OpenAPI khớp với route của Core Service

`backend/tests/openapi.contract.test.js` đọc mọi operation `/api/v1/*` trong `docs/openapi.yaml` (trừ `/api/v1/payments/*` của Payment Service và `/internal/v1/*`) rồi gọi vào ứng dụng thật bằng `supertest`. Operation nào rơi vào handler 404 "Không tìm thấy endpoint." (không có route hoặc sai method) thì test đỏ. Có một test đối chứng chứng minh cách dò phân biệt được route không tồn tại.

Kết quả lịch sử (local, Role A tự chạy, 2026-12-06, trên `main` `b0d033c`): 4 test đạt; backend 314/314, lint sạch. Kiểm tra độ nhạy: đổi tên một đường dẫn trong OpenAPI thì test đỏ và nêu đúng `GET/POST /api/v1/cinemaz`. Sau khi C-08 và C-10 được triển khai, `KNOWN_GAPS` hiện rỗng; test yêu cầu route hủy booking hiện diện.

Test C-10 cũng xác nhận hai endpoint Payment reservation/refund có trong OpenAPI và yêu cầu xác thực. Kiểm tra này không xác minh toàn bộ schema request/response, tham số hoặc mọi route thiếu trong OpenAPI; các bộ regression Payment riêng kiểm tra hành vi chi tiết.

### A-11 / #111 — Khôi phục phiên

- Cookie còn hiệu lực và UUID hợp lệ khôi phục phiên sau khi tải lại, kể cả với React StrictMode.
- Thiếu UUID hoặc UUID không hợp lệ đưa ứng dụng về Guest ngay, không gọi API. UUID không hợp lệ bị xóa.
- Cookie hết hạn, bị thu hồi hoặc lỗi tải hồ sơ khiến ứng dụng xóa UUID và trở về Guest mà không thử lại.
- Đăng nhập trong lúc khôi phục ưu tiên phiên mới. Đăng xuất hủy kết quả khôi phục, xóa UUID và dọn bộ nhớ đệm truy vấn.
- Khi làm mới định kỳ thất bại và phiên bị hủy, UUID cũng bị xóa.
- Sau khi đăng nhập hoặc khôi phục, sessionStorage chỉ chứa UUID tài khoản và cả hai loại bộ nhớ trình duyệt đều không chứa access token.
- Trang được bảo vệ hiển thị trạng thái chờ khi khôi phục. Nếu phiên hợp lệ, URL vẫn giữ nguyên. Nếu trở về Guest, trang đăng nhập nhận đường dẫn ban đầu qua `state.from`.

Kết quả (local, ngày 2026-12-06): trên `main` `b0d033c` cộng mã khôi phục phiên, frontend lint đạt; `npx vitest run` 181/181 (thêm 11 test, trước là 170); `npm run build` thành công. Chạy với backend và PostgreSQL 17 thật bằng Chrome headless (trên `main` `92900f6` cộng mã khôi phục phiên, chưa chạy lại sau khi cập nhật `main`): 20/20 kiểm tra đạt, gồm reload giữ phiên với đúng một lần refresh, cookie hết hạn về Guest không lặp request, hai tab reload cùng lúc không làm hỏng chuỗi xoay vòng, và không có token trong `sessionStorage`/`localStorage`. Chi tiết, ảnh và giới hạn: [docs/evidence/A-11/session-recovery](evidence/A-11/session-recovery/README.md).

## Thông báo "tài khoản đã tồn tại" (#110, P2)

Email thông báo cho tài khoản đã xác thực được gửi **sau khi** transaction nhả khoá dòng `users`, nên độ trễ SMTP không giữ khoá. Mỗi người nhận nhận tối đa 3 thông báo trong 15 phút (cùng mức với mã xác thực); các lần đăng ký sau vẫn nhận cùng phản hồi `accepted`. Bộ đếm nằm trong bộ nhớ của tiến trình, nên mất khi khởi động lại và không chia sẻ giữa nhiều instance. Email chứa mã OTP vẫn gửi trong transaction để lỗi SMTP rollback toàn bộ (Role D xác nhận). Test: `auth.service.test.js` (thứ tự nhả khoá và giới hạn theo người nhận; bỏ giới hạn thì 1 test đỏ).

## Xác thực email sau khi đăng ký lại

Trước đây, người khác có thể đăng ký lại email khách hàng chưa xác thực bằng mật khẩu của họ. Khi chủ email nhập mã mới, tài khoản được kích hoạt với mật khẩu của người đăng ký lại.

Bài kiểm thử PostgreSQL trong `backend/tests/integration/auth.db-check.mjs` tái hiện hai lần đăng ký và kiểm tra `verify-email` yêu cầu cả mã và mật khẩu đang lưu. Mật khẩu không khớp trả cùng `400 INVALID_CODE` như mã sai và giữ mã chưa dùng. Chủ email có thể đăng ký lại bằng mật khẩu của mình, xác thực bằng mã mới và đăng nhập. Mật khẩu do người khác đặt bị từ chối sau khi khôi phục.

## A-09 password reset review (#109)

Forgot-password locks the user row by ID before reading the cooldown or issuing a token. Issuance inserts the new token, and successful SMTP delivery invalidates older links in a separate transaction. Redemption looks up the token's owner without a row lock, locks the user, then locks and revalidates the token. The same order applies when requests to issue and redeem overlap.

Run `npm run lint && npx vitest run` from `backend`. The unit tests check the query and lock order. With `TEST_DATABASE_URL` set to a migrated PostgreSQL `cinema_test`, run `node --test tests/integration/auth.reset-check.mjs`. The test raises the forgot-password IP budget in its fixture so ten parallel HTTP requests reach the cooldown logic. All ten should receive the generic 202 response, with exactly one email and one valid unused token. Concurrent redemption still permits just one successful reset and verifies that existing sessions are revoked.

**Hạn mức và gửi liên kết đặt lại mật khẩu.** Mỗi tài khoản có tối đa 3 lượt gửi trong 60 phút, cách nhau ít nhất 60 giây. Nếu gửi thất bại, hệ thống giữ dòng token và đánh dấu `used: true`. Lượt gửi đó vẫn tính vào cả hai giới hạn. SMTP chạy sau khi transaction kết thúc, với timeout kết nối, lời chào và socket. Liên kết trước vẫn dùng được khi lượt gửi mới đang chờ hoặc thất bại. Khi gửi thành công, các liên kết cũ hơn hết hiệu lực. Khi đổi mật khẩu, mọi liên kết hiện có đều hết hiệu lực, kể cả lượt gửi đang chờ. Unit test và `auth.reset-check.mjs` kiểm tra cả hai giới hạn sau các lượt gửi lỗi liên tiếp, đổi mật khẩu bằng liên kết trước, hai lượt gửi chồng nhau cùng thất bại, đổi mật khẩu khi đang gửi và không kích hoạt lại token đã dùng. Nếu tiến trình khởi động lại trước khi ghi nhận kết quả gửi, cả hai liên kết có thể còn hiệu lực đến khi hết hạn hoặc có một lần đổi mật khẩu. Hàng đợi bền vững thuộc D-11.

### A-11 — Tài khoản và lịch sử đặt vé

- Mở danh sách và chi tiết qua các tuyến tài khoản. Kiểm tra khách chưa đăng nhập được chuyển đến trang đăng nhập và giữ đường dẫn ban đầu, admin/staff bị từ chối, và chỉ khách hàng thấy liên kết trên điều hướng và hồ sơ.
- Kiểm tra Bearer token, credentials, mã đặt vé được mã hóa trong đường dẫn, tham số lọc và phân trang. Kiểm tra dữ liệu đầy đủ, tối thiểu, lồng nhau và sai kiểu.
- Lọc theo trạng thái, kiểm tra việc quay về trang đầu và phân trang đến hai đầu danh sách. Mở chi tiết rồi quay lại để kiểm tra bộ lọc và trang được giữ.
- Kiểm tra trạng thái tải, lỗi và thử lại, danh sách trống có hoặc không có bộ lọc, và tham số trang không hợp lệ. Dùng Tab để đến bộ lọc, liên kết chi tiết và các nút phân trang. Kiểm tra chuỗi HTML hiển thị nguyên dạng và chuỗi dài xuống dòng tại 360 px.
- Kiểm tra trạng thái xác nhận, chờ thanh toán, hoàn tiền và trạng thái lạ. Kiểm tra lỗi 401 có liên kết đăng nhập, lỗi 403/404 có cùng thông báo, và lỗi khác có thể thử lại. Mục vé điện tử hiển thị “Chưa khả dụng” cho booking chưa xác nhận, đã hủy hoặc đang hủy; booking đã xác nhận có liên kết “Tra cứu vé bảo mật” tới `/tickets` (không có QR, mã đặt vé, email hay token trong URL hoặc DOM). Thao tác hủy và trạng thái phản hồi được kiểm thử theo các bằng chứng tích hợp bên dưới.
- Kiểm tra localStorage và sessionStorage sau khi tải danh sách, chi tiết và khi lỗi. Kiểm tra cache của hai khách hàng dùng chung QueryClient. Đổi tạm kiểu hiển thị của đơn chờ thanh toán thành kiểu thành công để kiểm tra độ nhạy, sau đó khôi phục.

Kết quả (local, Role A tự chạy, 2026-12-08, trên `main` `52cf695`): frontend lint đạt; `npx vitest run` 340 test, build thành công. Khi máy tải nặng, 1 đến 2 ca lazy-route trong `router.integration.test.jsx` đôi khi hết thời gian chờ (có sẵn trên các nhánh khác, không riêng PR này); chạy riêng file đó đạt 15/15 hai lần liên tiếp, lần chạy đầy đủ sạch gần nhất của bộ test cũ (trước khi thêm test 401/400) là 338/338; `npm run build` thành công. Hợp đồng dữ liệu được kiểm tra bằng `BookingService.serializeBooking` thật của backend rồi đưa qua `normalizeBooking`: mọi trường hiển thị (mã đặt vé, trạng thái, tổng tiền, số ghế, phim, rạp, phòng, giờ chiếu, ghế, combo, thanh toán) đều đọc đúng. Lưu ý: API không trả `holdExpiresAt`, nên đơn chờ thanh toán không hiện hạn giữ chỗ.

Kết quả trên Chrome thật (2026-12-06, chạy khi backend C-08 chưa có, **chưa chạy lại** với API thật): 17/17 kiểm tra đạt với đăng nhập, khôi phục phiên và route guard thật nhưng dữ liệu đặt vé giả ở tầng trình duyệt. Chi tiết, ảnh và giới hạn: [docs/evidence/A-11/account](evidence/A-11/account/README.md).

**Cập nhật #117 (2026-12-17/18, PR #179).** Các lượt responsive và contrast tại `97f3de1` diễn ra trước delta `ceb789e` (link vé và focus); chúng chưa kiểm thử delta đó trên trình duyệt. Frontend account, tickets: 87 test đạt ở commit `4549d2b`, lint sạch. Bằng chứng trình duyệt trên giao diện sau #178 (CineNova): responsive 360/768/1280 60/60 ([docs/evidence/A-11/responsive/README.md](evidence/A-11/responsive/README.md)), contrast cho 9 trạng thái (cùng README), và chạy lại các luồng hủy 200, 202 và tải lại, 503, IDOR 404, khôi phục phiên trên stack thật tại SHA `4549d2b` ([docs/evidence/A-11/integration-rerun/README.md](evidence/A-11/integration-rerun/README.md), gồm các lần lỗi và chạy lại). Lượt A-16 ngày 2026-12-13 ([docs/evidence/A-16/browser/README.md](evidence/A-16/browser/README.md)) chạy trước #178 và được giữ làm lịch sử. Giới hạn: Chrome headless, HTTP local, dữ liệu tổng hợp; cờ `Secure` chưa kiểm trên HTTPS thật; contrast chỉ đo trong `main` và dialog, không gồm header và footer; không phải audit WCAG đầy đủ. #117 vẫn mở.

**Cập nhật A-11 (2026-12-20):** Theo review Role D, [E2E job #179](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50630122483/job/156226785895) có 16 PASS, E2E-03/04 PASS; theo review Role B, HEAD `53728f8` 21/21 CI SUCCESS. Lượt tài liệu này chưa tự đọc log CI. [Vòng 8](evidence/A-11/responsive/round8-dcd6473/profile-main-round8b.json) đo Profile link; [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) đã merge `75518ad`. [Vòng 10 4D/4E/4F](evidence/A-11/responsive/round10-532fc48/README.md) có JSON chuỗi Tab ba viewport, ảnh History và giới hạn đo. Contrast Detail/focus phối hợp [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183); chưa xác minh WCAG AA đầy đủ. [Bảng AC](evidence/A-11/integration-rerun/README.md#bảng-đối-chiếu-117--chưa-nghiệm-thu-toàn-bộ) phân biệt source và job lịch sử; HTTPS staging chưa có – owner D; sign-off chưa xác minh – owner A/D. #117 giữ OPEN.

---

### B-10 — Quản trị Catalog Combo, Booking UI, Reports & TimeSlot (Issue #119)

- **Backend Combo CRUD & Snapshot (`tests/product.admin.test.js`):** kiểm tra phân quyền `admin`-only (`401`/`403`), validate input (`400`), `Cache-Control: no-store`, chặn xóa combo đã có trong `booking_items` (`409 RESOURCE_IN_USE`), và `GET /api/v1/products` chỉ trả combo đang `is_active = true` đúng 4 trường contract C-05.
- **Movie `timeSlot` & FK Guard (`tests/movie.test.js`):** kiểm tra `timeSlot` (`morning`/`afternoon`/`evening` theo `Asia/Ho_Chi_Minh`) kết hợp `showtimes.status = 'on_sale'` và chặn xóa phim đang có suất chiếu với `409 RESOURCE_IN_USE`.
- **Reports Edge Case (`tests/report.test.js`):** kiểm tra `fromDate <= toDate`, fallback `tickets_sold = 0` khi thiếu `booking_seats`, và phân quyền `manager` theo `cinemaIds`.
- **PostgreSQL Integration (`tests/integration/b10.catalog-report-check.mjs`):** kiểm tra migration `20261206000200_b10_product_catalog_fields.cjs` (up/down), RBAC `401`/`403`, lọc `q`/`isActive` và xóa combo chưa đặt (`DELETE 200`), sửa giá combo không đổi `booking_items.unit_price_vnd`, ẩn combo tắt bán khỏi Checkout (`404 PRODUCT_NOT_FOUND`), autocomplete `/movies/search`, lọc phim `cinemaId + date + timeSlot` loại trừ `draft`, `DELETE /movies/:id` trả `409`, báo cáo doanh thu & lấp đầy (`/reports/revenue`, `/reports/occupancy`) đúng phạm vi Manager, và `GET /api/v1/admin/bookings` (seed cả đơn `cinema2`, đơn Guest, `payments.idempotency_key` và bản ghi `tickets`; xác minh Manager loại trừ `cinema2`, mask `emailMasked`, và không lộ email/SĐT gốc, `qr_token_hash`, `manual_code_hash`, `provider_reference`, `idempotency_key`, `password_hash`).
- **Frontend (`AdminCombosPage.test.jsx`, `AdminBookingsPage.test.jsx`, `admin.test.jsx`, `movies.test.jsx`):** kiểm tra CRUD combo + invalidate `['booking-products']` + xử lý `409`, `/admin/bookings` (summary, bộ lọc, sắp xếp `sortBy`/`sortOrder`, nút `Xóa bộ lọc`, validate ngày, modal Booking Detail chỉ đọc đối chiếu trực tiếp `BookingService.serializeBooking` với `confirmation_status: 'completed'` không lộ PII/credentials, phạm vi Manager), đóng modal xóa phim khi `409`, nút `Thử lại` khôi phục sau lỗi API trên `AdminMoviesPage`/`AdminShowtimesPage`/`AdminPricesPage`, chặn ô giá trống để không lưu nhầm `0 ₫` và giữ hiển thị/lưu giá `0 ₫` hợp lệ trên `AdminPricesPage`/`AdminShowtimesPage`, Recharts trên `AdminReportsPage`, và bộ lọc `timeSlot` ở `/movies` + `/movies/:id`.
- **Kết quả xác minh follow-up (`feat/B-10-followup-acceptance`, candidate `71cbbd1`, Windows Node `v26.13.1`):** backend lint `0 errors`, Vitest `47/47` files (`478/478` tests), `test:d11` `26/26`, OpenAPI `js-yaml` `50` paths + `openapi.contract.test.js` `4/4`, `b10.catalog-report-check.mjs` `node --check` & ESLint `0 errors`; frontend lint `0 errors`, Vitest `36/36` files (`353/353` tests PASS với `NODE_OPTIONS='--no-experimental-webstorage'` trên Node 26), `npm run build` PASS, `npm audit --omit=dev` `0 vulnerabilities`. PostgreSQL integration và Compose/D-08 QA được ghi nhận `SKIP` local do máy không có Docker/PostgreSQL và xác minh trên GitHub Actions CI (`backend-db-integration`) của PR #164.
- **Chi tiết, Catalog Audit Matrix & ghi chú Google Docs:** [docs/evidence/B-10](evidence/B-10/README.md).

## Thời gian đăng nhập với email không tồn tại (#139)

Chạy local 2026-12-11, Node 24, trên `main` `e363473` (đã gồm #162) cộng thay đổi này. Chưa chạy trên CI sau lần sửa này, chưa chạy với trình duyệt hay Compose.

- `login` với email không tồn tại xác minh mật khẩu với một hash giả **cố định** (`MISSING_USER_PASSWORD_HASH`, cùng tham số scrypt với hash thật) rồi trả cùng `UNAUTHORIZED`. Không tạo hash lúc chạy nên không có công việc khởi tạo, không có hai lần `scrypt` ở request đầu sau khi khởi động và không có promise lỗi bị giữ lại. Plaintext của hash giả không thuộc tài khoản nào; email lạ không bao giờ có session, kể cả khi gửi đúng plaintext đó.
- Test `tests/auth.login-timing.test.js` đếm số lần gọi `scrypt` thực, không warm-up: request đầu tiên với email lạ chạy đúng 1 lần (đỏ trên bản hash lười trước đó); email có thật sai mật khẩu 1 lần với cùng response; 6 request song song với email lạ chạy 6 lần; mật khẩu trùng plaintext của hash giả vẫn `UNAUTHORIZED`.
- Đo trong tiến trình, không DB, 40 lần, trung vị, Node 24: trước — email có thật 64,6 ms, email lạ 0,0 ms (chênh 64,6 ms); sau — 65,3 ms và 65,0 ms (chênh 0,3 ms). Số đo không gồm truy vấn DB và mạng, không phải bằng chứng thời gian hằng định, và không thay thế đo trên môi trường thật.
- Không đổi OpenAPI vì phản hồi giữ nguyên.

### A-16 local JWT evidence

On the starting tree, `cd backend && npm run lint && npm test -- --run` produced 0 lint errors, 1 warning and 507/507 Vitest tests; `cd frontend && npm test -- --run` produced 357/357. The new short-key verifier regression was run against the old implementation with `cd backend && npx vitest run tests/auth.security.test.js -t 'rejects missing and short UTF-8 secrets'`: 1 failed, 24 skipped, as expected. PostgreSQL integration, browser, real SMTP and CI were not run in this environment. Integration fixtures changed: `auth.db-check.mjs`, `auth.reset-check.mjs`, `auth.rollback-check.mjs` and the shared `helpers/auth-token.js` use longer synthetic JWT secrets; no PostgreSQL test cases were added.

After the JWT change, `cd backend && npm run lint && npm test -- --run` produced 0 lint errors, 1 existing warning and 510/510 Vitest tests (47 files).

### A-16 refresh cookie and origin evidence

Starting tree: `cd backend && npm run lint && npm test -- --run` passed lint with 0 errors and 1 existing warning, and 510/510 Vitest tests (47 files). Before the fix, `cd backend && npx vitest run tests/auth.cookie.test.js -t 'missing Origin|fails closed for production HTTP'` failed all 4 targeted cases (6 skipped), as expected. The tests cover missing Origin despite a trusted Referer on login/refresh/logout, production HTTP with a spoofed forwarded protocol, and production HTTPS cookie flags. Existing CORS and frontend restore tests cover exact origins and recovery. No PostgreSQL test was added or changed for this work; PostgreSQL, browser, real SMTP and CI were not run.

After the change, `cd backend && npm run lint && npm test -- --run` passed with 0 lint errors, 1 existing warning and 517/517 Vitest tests (47 files). A final `cd backend && npm run lint` after the added cookie preservation tests also passed with the same warning.

### Schema dùng chung User (#158 mục 5a)

Schema FE và BE được duy trì tương ứng và đối chiếu bằng parity test. Docker build dùng hai context riêng `./backend` và `./frontend`; một package dùng chung tại gốc cần root build context, thuộc quyết định của Role D và chưa thực hiện ở đây. PATCH kiểm tra payload từng phần trước, sau đó BE kiểm tra lại khi đã gộp với vai trò và rạp hiện tại.

Kết quả cuối (local 2026-12-13, trên `main` `ee48d33` cộng thay đổi này; các số 381/383 và 382/384 với 2 lỗi `AdminUsersPage.test.jsx` do `cinema-1` không phải UUID ở các lượt chạy trước đã được sửa và không còn hiệu lực): `cd backend && npm run lint && npx vitest run` đạt lint (0 lỗi, 1 cảnh báo có sẵn) và 567/567 test; `cd frontend && npm run lint && npx vitest run && npm run build` đạt lint, 402/402 test (40 file) và build (3042 module). Test parity so sánh cả `parsed.data` của FE và BE (email viết hoa/khoảng trắng/dấu `+`, ký tự Kelvin, UUID viết hoa, 100 ID), và `AdminUsersPage` gửi đúng `parsed.data` (test kiểm payload thật; đỏ khi gửi lại state thô). Chưa có parity cho `userIdSchema` (chỉ có ở BE) và chưa có một module dùng chung FE/BE.

## Giới hạn lần nhập sai mã xác thực email (#140)

Chạy local 2026-12-13, Node 24, PostgreSQL 17 sạch, trên `main` `e2feb1f` (đã gồm #162, #133 và #143) cộng thay đổi này. Chưa chạy trên CI sau lần sửa này, chưa chạy với trình duyệt hay Compose.

- `verifyEmail` khóa dòng `users`, **kiểm tra mật khẩu trước**; chỉ khi mật khẩu đúng, mỗi mã sai mới cộng 1 vào `failed_attempts` của mã còn hiệu lực mới nhất (cùng thứ tự khóa với `verifyEmail` cũ); đủ 5 thì `used = true`. Sai mật khẩu (kèm mã đúng hay sai) không tính, nên người chỉ biết email không thể vô hiệu mã của tài khoản chưa xác thực, kể cả Staff. Mọi nhánh sai vẫn trả `INVALID_CODE`.
- Mỗi yêu cầu chạy đúng một lần `scrypt`: email lạ dùng `MISSING_USER_PASSWORD_HASH` (từ #139), email có thật kiểm tra mật khẩu thật; luôn trả `INVALID_CODE`, không ghi DB. Test `auth.verify-timing.test.js` đếm `scrypt` thật (email lạ, sai mật khẩu, đúng mật khẩu sai mã, 6 yêu cầu song song; đỏ khi bỏ nhánh email lạ). Không đo thời gian, không khẳng định constant time; vẫn dưới giới hạn IP 10 lần/15 phút.
- Test đơn vị (`auth.flow02.test.js`: 5 lần sai khóa mã, sai mật khẩu không tính, đỏ trên thứ tự cũ) và PostgreSQL (`auth.verify-attempts-check.mjs`: 12 lần sai song song dừng ở 5; 12 lần sai mật khẩu vào tài khoản Staff chưa xác thực không làm đổi bộ đếm và Staff vẫn xác thực được; ràng buộc 0..5). `auth.db-check.mjs`: mã sai tăng `failed_attempts` thêm 1.
- Migration `email_verification_tokens.failed_attempts` (mặc định 0, `CHECK` 0..5, ràng buộc cứng bằng giới hạn trong code); đã chạy `migrate:rollback` rồi `migrate:latest` lại thành công. Giới hạn theo từng mã, quota cấp lại mã không đổi.
- **Chưa giải quyết:** nếu chính chủ (biết mật khẩu) nhập sai 5 lần, mã bị vô hiệu: Customer đăng ký lại để lấy mã mới; Staff/Manager/Admin chưa xác thực chưa có API cấp lại mã công khai, cần Admin/DB hoặc luồng cấp lại thống nhất với #161 (không làm trong PR này).
- Backend lint 0 lỗi, vitest 543/543 (53 file), `npm run test:integration` 151/151 (33 migration, gồm `auth.verify-attempts-check.mjs` 3/3). Không đổi schema OpenAPI, chỉ thêm mô tả.

### Băm mật khẩu bcrypt + HMAC-SHA384 + pepper (#158 mục 6, thiết kế của Role D, comment 7657247489)

Chạy local 2026-12-13, Node 24, PostgreSQL 17 sạch, trên `main` `ee48d33` cộng thay đổi này. Chưa chạy trên CI; chưa có kết quả CodeQL mới.

- Hash mới: `bcrypt-hmac-sha384$v1$` + bcrypt cost 12 trên `base64(HMAC-SHA384(mật khẩu, AUTH_PASSWORD_PEPPER))` (64 ký tự ASCII nên mật khẩu tới 128 ký tự không bị cắt ở 72 byte). Cột `users.password_hash` là varchar(255), hash dài 82 ký tự. Không còn SHA-256 không khóa trên mật khẩu (`grep` trong `src` và `tests` không có kết quả).
- Cấu hình (Role D chốt, 7657373290/review `0e13a7e`): `AUTH_PASSWORD_HASH_READ=legacy|dual` (mặc định `legacy`: chỉ scrypt, dùng khi DB chưa có hàng bcrypt) và `AUTH_PASSWORD_HASH_WRITE=scrypt|bcrypt` (rỗng = scrypt; `bcrypt` bắt buộc `dual`). `dual` cần `AUTH_PASSWORD_PEPPER` ≥ 32 byte UTF-8, dù writer bật hay tắt; pepper chỉ ở Core, khác khóa JWT/OTP/ticket. Giá trị lạ/gõ sai không còn rơi về scrypt. Production không khởi động khi: tổ hợp sai, pepper ngắn, pepper là placeholder `replace-with…`, hoặc pepper trùng `AUTH_JWT_SECRET`/`AUTH_VERIFICATION_PEPPER`/`TICKET_LOOKUP_SECRET` (`auth.config-production`, có test chạy `server.js` thật). Chỉ tên biến và fixture tổng hợp trong `.env.example`, test và `docker-compose.yml`.
- Fail-closed đồng nhất: cấu hình sai thì `login`, `verifyEmail`, `register`, `createStaff`, `resetPassword` trả `503 AUTH_NOT_CONFIGURED` **trước mọi truy vấn DB**, bất kể email lạ/scrypt/bcrypt (`auth.password-hash.test.js` không chạm DB, không gửi OTP; `auth.password-runtime-check.mjs` qua HTTP + PG: không ghi OTP/session/hash). Reader `legacy` không đọc hàng bcrypt (trả sai mật khẩu), nên chỉ dùng trước khi có hàng bcrypt đầu tiên.
- Triển khai/rollback: (1) triển khai ảnh `dual` + pepper với writer `scrypt`; (2) khi mọi instance là `dual`, đặt writer `bcrypt`. Sau lần ghi bcrypt đầu tiên **không** tắt `dual` hay bỏ pepper, kể cả khi tắt writer; ảnh rollback phải là reader `dual` cùng pepper/phiên bản `v1`. Quản lý secret, preflight đếm hàng theo tiền tố, ảnh dự phòng và chính sách xoay khóa thuộc Role D (không có xoay khóa tự động).
- `tests/auth.password-hash.test.js` (hasher + login): định dạng có phiên bản, độ dài ≤ 255, fail-closed, pepper khác không đăng nhập được, hash trần/không rõ scheme bị từ chối, mật khẩu 128 ký tự và nhiều byte >72 byte phân biệt từng byte, nâng cấp sau đăng nhập đúng, giữ scrypt khi sai mật khẩu hoặc chưa xác thực, không ghi đè mật khẩu vừa đổi, lỗi nâng cấp không làm hỏng đăng nhập, mặc định (cờ tắt) không ghi gì.
- `tests/auth.password-work.test.js`: đếm `scrypt` và `bcrypt.compare` thật cho login và verify-email: có pepper thì email lạ, tài khoản scrypt, tài khoản bcrypt đều chạy đúng 1 scrypt + 1 bcrypt (công việc kép); không pepper (mặc định) đúng 1 scrypt. `auth.login-timing` và `auth.verify-timing` giữ nguyên bản `main` (đếm `scrypt`, cờ ghi tắt, không pepper).
- `tests/integration/auth.password-upgrade-check.mjs` (PostgreSQL thật, 7 test): sai mật khẩu giữ hash cũ; đúng mật khẩu nâng lên bcrypt một lần; 6 login song song đều thành công và đúng 1 lần cập nhật đổi hàng (đếm rowCount của 6 CAS); mật khẩu đổi giữa chừng không bị ghi đè; **reset mật khẩu thật** thắng race nâng cấp (mật khẩu cũ bị từ chối, mới đăng nhập được, chỉ còn session sau reset); reader `dual` + writer tắt đọc hàng bcrypt và không ghi (ảnh rollback); verify-email của tài khoản chờ OTP (sai mật khẩu không tốn lượt, hash không đổi); tài khoản mới đúng 128 ký tự nhiều byte (`Aa1` + 125 `é`, 253 byte). `auth.password-runtime-check.mjs` (HTTP + PG, 2 test): register → OTP → login → reset → refresh/revoke với writer bcrypt và 128 ký tự; reader `dual` thiếu pepper trả 503 cho email lạ/scrypt/bcrypt ở login, verify-email, register, không ghi OTP/session/hash.
- `verifyEmail` kiểm mật khẩu **trước** và ngoài transaction, nên băm không giữ khóa hàng `users` hay kết nối; trong transaction hash được so lại và đổi hash thì trả `INVALID_CODE`.
- Đo (máy 4 lõi, không DB, mật khẩu sai, mô-đun băm): tuần tự 20 lần: email lạ trung vị 488 ms (p95 515), tài khoản scrypt 483 (516), bcrypt 481 (523), mặc định `legacy` 64 (74). Song song 4, 24 yêu cầu mỗi nhánh: email lạ 598 ms (p95 638, 6,5 req/s), scrypt 600 (664, 6,5), bcrypt 611 (735, 6,3), 0 lỗi; `legacy` mặc định 116 (143, 33,1 req/s). Chế độ `dual` đắt hơn rõ (một bcrypt cost 12 mỗi lần đăng nhập/xác thực); không giảm cost. Chưa đo qua DB/HTTP thật hay trên Render Free.
- Backend lint 0 lỗi, vitest 600/600 (56 file), `npm run test:integration` 160/160 (33 migration), frontend lint sạch và vitest 406/406, D12 `history` PASS, không còn `createHash('sha256')` trên mật khẩu. Chưa chạy: D12 Phase 3, Compose/Mailpit, trình duyệt thật, CI/CodeQL trên commit mới, `bundle-check.mjs` thêm tên khóa (Role D).

### A-16 sửa theo review #167 (local 2026-12-13, chưa push, chưa chạy CI)

- CodeQL `Missing rate limiting` ở `auth.security.test.js`: bỏ hai route tạm `app.get('/core'|'/payment')`; test dùng `createApp` và `createPaymentApp` thật (có rate limiter của app) với khóa ngắn, vẫn khẳng định 503 `AUTH_NOT_CONFIGURED` và không dùng biến môi trường thay thế. Chưa có kết quả CodeQL mới (cần CI); chưa dismiss alert nào.
- Origin: `docs/api-contract.md`, `docs/openapi.yaml` (login/refresh/logout) và `docs/a06-auth-cinema.md` ghi đúng "Origin chính xác, Referer một mình không đủ, production cấu hình sai trả 503". Thêm test 503 cho cả ba endpoint cookie với `FRONTEND_ORIGIN` thiếu, không hợp lệ hoặc HTTP.
- Boot thật: `auth.config-production.test.js` chạy `node src/server.js` và `node src/payment-server.js` với `NODE_ENV=production`, khóa ngắn; thoát mã 1 và stderr có thông điệp (đỏ khi bỏ lời gọi ở `payment-server.js`). Thêm ca đếm byte UTF-8 (`'é'.repeat(15)` bị từ chối, `16` được).
- Schema FE/BE: test parity so sánh `parsed.data` của hai phía; `AdminUsersPage` gửi `parsed.data` cho tạo Staff và đổi quyền (bản xác nhận giữ đúng giá trị đã parse); test payload đỏ khi gửi lại state thô.
- Chưa làm: `cookie-parser`, module Zod dùng chung, parity cho `userIdSchema`, đổi `frontendOrigin()` sang `proxyEnv` hoặc so `value === url.origin` (có thể làm 503 cho cấu hình có dấu `/` cuối; cần Role D xác nhận), phân trang `GET /admin/users` qua Zod, xác nhận cấu hình `AUTH_JWT_SECRET`/`FRONTEND_ORIGIN` thật (Role D), kiểm tra trình duyệt login/refresh/logout/reload.
- **CodeQL `js/insufficient-password-hash`** (5 alert trên `5c5fb8a`, #57–#61): SHA-256 không khóa trên mật khẩu đã được thay bằng HMAC-SHA384 với `AUTH_PASSWORD_PEPPER` và bốn bản sao `prehash` trong test đã bị xóa (test dùng hasher của dịch vụ hoặc hash scrypt cố định). Chưa có kết quả CodeQL cho commit mới; nếu quy tắc vẫn gắn cờ HMAC thì báo đúng HEAD/check/đường dẫn cho Role D, không tự dismiss.

### A-16 Auth caller cho Notification REST (#158 / #161, stack trên nhánh #161)

Mặc định không đổi: không đặt `D11_NOTIFICATION_URL`/`D11_INTERNAL_API_KEY`/`D11_INTERNAL_HMAC_SECRET` thì Core vẫn gửi bằng SMTP cũ. Khi đã cấu hình REST, ba thư Auth đi qua receiver có chữ ký và **không bao giờ** rơi về SMTP nếu REST lỗi.

- **OTP đăng ký / Staff:** mã được lưu và commit **trước**, chỉ gửi sau commit; `X-Internal-Event-Id` = id dòng `email_verification_tokens` (UUIDv4), `expiresAt` = hạn thực của mã. Không giữ khóa dòng khi gửi.
- **Kết quả gửi:** `NOTIFICATION_DELIVERY_UNCONFIRMED` và `IDEMPOTENCY_CONFLICT` (409: receiver đã có event này nên lần trước có thể đã gửi) là *chưa xác nhận*: giữ mã và tài khoản, không retry, không void, không khôi phục. Chỉ 400/401/403/413/415/429, dữ liệu cục bộ sai và lỗi SMTP cũ là *đã biết chưa gửi*, và bù trừ chạy **dưới khóa dòng user**: tài khoản mới chỉ bị xóa khi vẫn chưa xác thực, mật khẩu chưa bị thay, và mã của mình là mã duy nhất còn sống (nếu một đăng ký lại đồng thời đã tiếp quản thì chỉ void mã của mình); tài khoản chưa xác thực được đăng ký lại thì khôi phục đúng trạng thái cũ (mật khẩu bằng compare-and-set, mã cũ), chỉ khi mã mới vẫn là mã mới nhất. `createStaff` trả `503`, đăng ký công khai vẫn `202` (#110). Mã chưa từng gửi bị xóa thì không tính vào hạn mức, giống khi cả giao dịch từng bị rollback.
- **Đặt lại mật khẩu:** event ID = id dòng `password_reset_tokens`, thêm `expiresAt`; vẫn gửi nền sau câu trả lời. Gửi thất bại đã biết giữ nguyên bù trừ #133 (liên kết mới bị vô hiệu, liên kết cũ còn dùng được); chưa xác nhận thì cả hai liên kết cùng còn hiệu lực đến khi hết hạn hoặc một liên kết được dùng (reset vô hiệu hóa tất cả).
- **Bù trừ không phục hồi trạng thái cũ (Role D re-review `e08f6bd`):** mỗi lần phát hành mã lưu ảnh chụp danh tính tài khoản (`role`, `authorization_version`, `updated_at`); bù trừ dưới khóa dòng user chỉ chạy khi danh tính vẫn nguyên, nếu Admin cập nhật trong lúc gửi thì chỉ void mã của mình, không xóa hay khôi phục tài khoản. Mã đã biết chưa gửi được ghi vào `knownUnsent` (theo tiến trình, hết hạn cùng mã) nên **không bao giờ** được khôi phục: khi A bị B thay thế rồi cả hai đều thất bại (cả hai thứ tự), không còn OTP cũ nào sống lại và tài khoản chưa từng nhận thư bị xóa. Resend đặc quyền: thất bại đã biết thì void (không xóa) mã mới, nên lần thử vẫn tính vào quota 3 mã/15 phút, và mã cũ **còn hạn đã từng gửi** dùng lại được để Admin không mất mã đang dùng được; mã cũ đã hết hạn không sống lại; kết quả chưa xác nhận giữ mã mới, mã cũ vẫn bị vô hiệu. Hai lần đăng ký lại chồng nhau trên tài khoản chưa xác thực mà cả hai đều thất bại đã biết cho cùng kết quả ở mọi thứ tự (Role D re-review `997d95a`): khi A thất bại trước và thấy mình đã bị B thay thế thì A chỉ đánh dấu `knownUnsent` kèm dữ liệu khôi phục; khi B thất bại, bù trừ đi ngược qua các lần thay thế đã biết chưa gửi tới trạng thái gốc, trả lại mật khẩu và mã đã gửi ban đầu, và xóa mọi mã chưa từng gửi. Admin cập nhật xen giữa vẫn không bị ghi đè. Quota 3 mã/15 phút cho phép tối đa hai lần thay thế chồng nhau. Giới hạn: `knownUnsent` không chia sẻ giữa các instance.
- **Account-exists:** chính sách: tối đa 3 thư mỗi email trong **mọi cửa sổ trượt 15 phút của một tiến trình** (log trong bộ nhớ, như trước); event ID mỗi slot là HMAC ổn định (email, cửa sổ cố định 15 phút, chỉ số slot trong cửa sổ đó), nên khởi động lại hoặc instance thứ hai chọn cùng slot sẽ gửi **cùng event** và receiver dedupe. Giới hạn còn lại: chỉ khi khởi động lại/chạy nhiều instance **và** rơi qua ranh giới cửa sổ cố định mới có thể gửi tới 2 × hạn mức (6); cần bảng dùng chung nếu Core chạy nhiều instance. Có test cho ranh giới cửa sổ, khởi động lại và 4 request đồng thời (đúng 3 thư).
- **Request ID:** controller truyền Request ID do server sinh (`outboundRequestIdHeaders`) xuống service rồi tới adapter Notification, giữ tương quan giữa các service; chỉ truyền khi có.
- **Staff resend:** `POST /api/v1/admin/users/:id/resend-verification` (Admin). Chỉ tài khoản Staff/Manager/Admin chưa xác thực (khách hàng, đã xác thực, không tồn tại: `404`); 3 mã mỗi 15 phút (`429`, `Retry-After: 900`); khóa dòng user, vô hiệu mã cũ, commit rồi mới gửi; `202` trả `expiresAt`, không trả mã.
- **Shutdown:** `server.js` đăng ký `authService.drain()` vào `createCoreShutdown` (sau khi HTTP đóng, trước khi hủy DB). `drain()` chờ cả việc gửi lẫn bước bù trừ DB (OTP sau commit, thư đặt lại nền, account-exists).
- **Chưa làm / không đổi:** không lưu bearer plaintext trong receipt/queue; không có hàng đợi bền cho thư đặt lại (khởi động lại giữa lúc gửi để lại hai liên kết cùng hợp lệ đến khi hết hạn, như #133); không retry mù, không fallback SMTP.
- **Bằng chứng:** `tests/integration/auth.notification-caller-check.mjs` (PG thật + route Express thật + client Notification ký thật, receiver giả bằng `fetch` ghi lại): sau-commit và event ID, void/giữ, bù trừ reset, drain, slot account-exists qua khởi động lại, resend. Chưa chạy: receiver Notification thật + Mailpit trong Compose (Role D sở hữu job D11 ở #161), trình duyệt.

## A-16 Zod dùng chung FE/BE

Các factory trong `shared/validation/` nhận instance `z` từ từng ứng dụng, không import dependency. Auth, user (gồm user ID) và cinema dùng chung quy tắc; mỗi phía giữ xử lý đầu vào, thông báo và độ chặt riêng. Các cặp sau dùng cùng quy tắc cho payload; adapter giữ chuẩn hóa và kiểm tra riêng khi cần.

| Cặp FE → BE | Trạng thái |
| --- | --- |
| Auth → auth | Dùng chung; xác nhận mật khẩu chỉ ở UI |
| Người dùng → user | Dùng chung |
| Rạp/phòng → cinema | Dùng chung; sơ đồ ghế dùng chung quy tắc hàng và số ghế, quy tắc ghép cặp giữ riêng |
| Khách đặt vé → booking guestInfo | Dùng chung; điện thoại theo giới hạn 8–20 ký tự của server |
| Phim → movie | Dùng chung |
| Combo → product | Dùng chung |
| Suất chiếu → showtime | Dùng chung; kiểm tra quyền và trùng lịch ở server |
| Giá vé → showtime price | Dùng chung; thứ tự giá là quy tắc UI |
| Tra cứu/hủy vé, soát vé, thanh toán | Chưa dùng chung: cách xử lý đầu vào của UI khác payload server |
| Report, seat-map, query, params | Không dùng chung: kiểm tra riêng server, không có form payload tương đương |

Docker build backend và frontend dùng context tại root, copy riêng mã ứng dụng và `shared`; môi trường dev mount `shared` chỉ đọc.

## A-16 nghiệm thu trên PR #170 (2026-12-13)

- **Một nguồn origin:** `auth.cookie.js` dùng `trustedOrigin` của `api-hardening.js`; `backend/tests/auth.origin-policy.test.js` kiểm khởi động, CORS và cookie Auth đồng nhất cho 10 cấu hình (dev mặc định/rõ ràng, sai định dạng, dấu `/` cuối, wildcard, production HTTPS/HTTP/thiếu, `STAGING_LOCAL`). Production không HTTPS: Auth 503 `AUTH_NOT_CONFIGURED`, không đặt cookie.
- **Pepper OTP/reset:** `assertVerificationPepperForProduction` (Core, production và runtime restricted): thiếu, ngắn, placeholder hoặc trùng JWT/password/ticket thì không khởi động; `auth.config-production.test.js`.
- **Admin gửi lại mã:** `AdminUsersPage.test.jsx` (chỉ tài khoản chưa xác thực không phải customer; 202/429/404/503; một request khi bấm đúp; hủy không gửi).
- **Hai lần thay thế đồng thời, kết quả không phụ thuộc thứ tự:** `auth.compensation.test.js` và ca PG tương ứng trong `auth.notification-caller-check.mjs`.
- **IDOR 403→404 (review Role D 12:54):** hủy booking, nhả hold và Payment process/read trên booking của người khác trả 404 `BOOKING_NOT_FOUND`, giống booking không tồn tại. Test: `booking.cancellation.routes.test.js`, `booking.cancellation-check.mjs`, `booking.hold-check.mjs` (ca mới "another Customer gets the same 404…"; đưa về 403 thì đỏ), `payment.process-check.mjs`; HTTP thật: `docs/evidence/A-16/browser/e2e-idor-404.mjs`. Guest thiếu/sai capability token trên booking Guest vẫn 403 `BOOKING_FORBIDDEN` (lỗi credential).
- **Trạng thái hủy trong chi tiết booking (review Role D 13:26):** `GET /bookings/:referenceCode` của chủ sở hữu có thêm `cancellation: { status } | null` (cancellation intent mới nhất; không có trong danh sách). Test: `booking.history.test.js` (chỉ ở chi tiết), `booking.cancellation-check.mjs` (202 rồi `preparing`/`refund_pending`, sau recovery `completed`; Customer khác 404), `BookingPages.test.jsx` (`preparing`/`refund_pending`/`refunded` ẩn nút hủy và hiện ghi chú chờ; `failed`/`completed`/không có thì không; đưa guard về như cũ thì 3 ca đỏ), `booking.api.test.js`; trình duyệt: `e2e-117-pending.mjs`. Ca chéo quyền sở hữu: Guest/Customer hai chiều ở `booking.hold-check.mjs`, `payment.process-check.mjs`, `booking.cancellation-check.mjs` (OTP Guest hợp lệ trên booking Customer vẫn 404 và OTP không bị tiêu thụ).
- **Route × vai trò:** `backend/tests/route-authorization-matrix.test.js` (315 ca, không cần database): mọi route Core được gọi với Guest, Customer, Staff, Manager, Admin trên middleware thật; ca quét mã nguồn đỏ nếu có route mới chưa có trong bảng; đột biến bỏ guard admin của `movie.routes.js` thì 9 ca đỏ. Các route Payment/nội bộ/chia sẻ nằm ngoài bảng và có suite riêng (ghi trong file test).
- **XSS ở SPA:** `frontend/src/features/movies/movie.xss.test.jsx` (payload `<script>`/`onerror` ở tên, mô tả, thể loại hiện thành chữ; `javascript:`/`data:` ở `trailerUrl` không chạy được nhờ React 19; render mô tả bằng `dangerouslySetInnerHTML` thì đỏ).
- **Trình duyệt thật (#111/#114/#117):** `docs/evidence/A-16/browser/` (script chạy lại, log, ảnh, giới hạn): 29/29 trên `ec6c149`, 30/30 trên `8e73174` và 20/20 lượt bổ sung 3 (`refund_pending` 202 qua proxy gây gián đoạn, tải lại vẫn chờ hoàn tiền và ẩn nút hủy, rồi tự khôi phục, 404 cho 4 API IDOR qua HTTP thật); các lượt sau có Payment Service thật (hủy thành công và hoàn tiền, 404 cho Customer khác), phiên bị thu hồi/hết hạn, hai tab đăng xuất, tìm theo địa chỉ, lọc phim và suất chiếu theo UUID rạp, bàn phím/focus. Ma trận 3 gate của #158 và ma trận route × vai trò: cuối `docs/security-report-auth.md`.

## D13 tooling

The D13 workflow performs strict YAML/reference/parameter checks, actual mounted Core/Payment/Notification route inventory, deterministic OpenAPI 3.1 generation and Redocly lint of both tracked and generated documents. Coverage uses locked Vitest V8 and publishes text, JSON summary and LCOV with SHA-scoped artifact names. Existing tests are retained; unit requirements are >=8 cases per module, each principal endpoint needs success/error evidence, RTL >=2 components, and Playwright Compose covers the five main flows. B11 owns the final services/api mapping and threshold; D10 owns full five-flow harness and release evidence. No threshold relaxation or skipped existing suites.

### D13 final integration

From `backend/`: `npm run openapi:update` intentionally refreshes the tracked manifest after reviewed schema changes; `npm run openapi:check-drift` fails on any uncommitted drift. `npm run openapi:inventory` compares all mounted Core/Payment/Notification REST paths. `npm run openapi:lint` and `npm run openapi:lint:generated` require a valid 3.1 spec. Run `npm test` for targeted Auth HTTP/Notification signed/Payment-history DTO regression alongside existing tests.

D13 workflow `default-compose` starts a disposable actual default root Compose project, verifies all three restricted identities, real OTP Mailpit registration/verification/login, signed notification adapter replay, migration inventory, repeat bootstrap/seed and restart; no credentials are printed. See deployment.md for the local command. This does not replace D10 five-flow Playwright.

Proposed B11 denominator: `npm run test:coverage:services-api` includes app.js/payment-app.js/notification-app.js, module service/controller/routes files and Notification module; all four metrics reported separately under coverage/services-api. `npm run test:coverage:services-api:threshold` applies 60% lines only when explicitly invoked; B11 confirms scope/metric before making it required. Existing broad coverage reporting and all mandatory tests stay intact. No coverage requirement is waived.

D13 review follow-up: representative actual HTTP responses are validated against the tracked OpenAPI contract in the existing PostgreSQL Booking, Payment, Ticket, catalog and report tests and the cancellation route Vitest suite (synthetic service results). The test matrix is in [D13 technical compliance](d13-technical-compliance.md#role-c-review-follow-up-representative-http-parity). D13 CI runs the proposed services/API report without the threshold and publishes its separate coverage summary/LCOV; B11 still confirms the scope/metric and enables the final required threshold. The development backend image copies only the tracked OpenAPI YAML to /docs, matching the source-relative test path; rebuild before testing a changed contract in Docker.

---

### B-11 — Hệ thống kiểm thử toàn diện, Coverage Gate `>= 60%`, Hiệu năng & Trợ năng (Issue #159, PR #165)

- **Bổ sung trực tiếp Vitest Unit & Supertest toàn hệ thống (Role B):**
  - `backend/tests/notification.unit.test.js` (22 cases, gồm `send-password-reset` & `send-account-exists`) & `backend/tests/core-lifecycle.unit.test.js` (7 cases): phủ toàn bộ `notification-app.js`, 10 file `src/modules/notification/*`, `core-recovery-worker.js`, `core-shutdown.js`, `config/db.js` (`readStatementTimeout`) và parity Ed25519 `service-token.js`; bảo toàn nguyên vẹn các suite `node:test` (`test:d11` 26/26 PASS, `service-token.native.mjs` 53/53 PASS).
  - `backend/tests/ticket.unit.test.js` (10 cases), `backend/tests/payment.unit.test.js` (9 cases, gồm `POST /internal/v1/payments/booking-history`), `backend/tests/booking.unit.test.js` (9 cases), `backend/tests/product.unit.test.js` (10 pure unit cases), `backend/tests/user.unit.test.js` (16 cases, gồm `U1`–`U8` pure schema unit tests), `backend/tests/share.unit.test.js` (`SH1`–`SH8`, 8 pure unit cases): bảo đảm toàn bộ `12/12` module backend đều đạt `>= 8` **pure unit** cases (không gộp HTTP/native/PG) và đủ `75/75` REST routes + `/share/movies/:id`.
  - Frontend: tách và kiểm thử thuần `bookingFlowReducer` (`booking-flow.reducer.test.js`, 12 cases), mở rộng `format.test.js` (10 cases), thêm `form-errors.test.js` (8 cases), `ticket.ui.test.jsx` (3 cases), `usability-a11y.test.jsx` (3 cases), cùng các test phân trang `>100` suất chiếu ở `admin.test.jsx` & `movies.test.jsx` -> sau đồng bộ `upstream/main` (`7a00a8e`) tổng **`47` file / `518` frontend tests PASS** (`NODE_OPTIONS=--no-experimental-webstorage` trên Node 26 local; native trên Node 22.22.0 CI).
- **Backend Coverage Gate (`backend/vitest.config.js` + `.github/workflows/ci.yml`):** Nâng coverage `backend/src/**/*.js` (chỉ trừ `src/server.js`, không loại business code) lên **`72.77%` Stmts / `67.04%` Branch / `77.21%` Funcs / `74.49%` Lines** trên CI `7a2710b` (test-merge `11f61a1`), bật ngưỡng CI `statements >= 60`, `lines >= 60`, và đạt **`75.40%` Stmts / `64.55%` Branch / `84.11%` Funcs / `76.46%` Lines** cho D-13 `services/api` (`85/85` files, `1310/1310` tests PASS, gồm `tests/b11.live-browser-qa.test.js` `7/7`).
- **Tối ưu DB, phân trang & benchmark (§3.3):** Bổ sung migration forward-only `20261212000100_b11_perf_indexes.cjs` (5 composite indexes trên `movies`, `showtimes`, `bookings`, `tickets` — đã được Role D xác nhận migrator/rollback/reapply PASS), phân trang có giới hạn (`limit <= 100`, tie-breaker `starts_at, id`, consumer `admin.api.js` & `movie.api.js` báo lỗi `PAGINATION_LIMIT_EXCEEDED` khi vượt 20 trang / 2000 bản ghi) trên `GET /api/v1/showtimes`, và script benchmark PostgreSQL (`backend/scripts/b11-perf-benchmark.mjs`) với `data.length >= 1`, D-13 gzip boundary (`compressionVerification.pass: true`), actual repository `EXPLAIN (ANALYZE, BUFFERS)` + `pg_indexes` inventory, và guard `B11_BENCH_ISOLATED_QA_DB` thu hẹp (CI run `49272221676`: `6/6` endpoint PASS trên dataset `25` phim / `105` suất / `5,968` ghế, list max p95 `8.69 ms`, seats `3.12 ms`; kết quả QA restricted Payment REST trên `928e881` run `49138920231` giữ làm evidence lịch sử).
- **Frontend Bundle, Live-Backend Lighthouse & WCAG AA (§3.3/§3.4):** Tự động hóa kiểm tra tổng initial JS gzip (`frontend/scripts/check-bundle-budget.mjs`, CI `frontend-checks`) đạt **`137.58 KB` gzip** (`140,878` bytes `<= 250 KB`, khớp 1-1 với `6` chunk thực tải cold-cache tại `/` trên Chrome); các bản sửa WCAG AA (`ErrorState.jsx`, `BookingFlowPage.jsx`, `PublicLayout.jsx`, `MovieDetailPage.jsx`, `TicketDetailPage.jsx`, `AdminCombosPage.jsx`, `MovieListPage.jsx` `text-rose-700`) đã có RTL + live DOM check; job CI `B11 live-backend Lighthouse and browser QA` (`backend/scripts/b11-live-browser-qa.mjs`, run `49281102019` với PG 17 + Core + Payment + production SPA) đạt **Performance `100/100`, Accessibility `100/100`, Best Practices `100/100`, SEO `92/100`, FCP `0.4 s`, LCP `0.5 s`, CLS `0`, `0` lỗi API** và **`60/60` browser checks PASS** (`39` screenshots `360`/`768`/`1280` trên Public, Booking Checkout/Payment Step, OTP Ticket Detail, Customer/Admin/Staff Check-in, 5-step keyboard `Tab` focus, và `2,328` DOM contrast checks `minContrastRatio: 4.53 >= 4.5`).
- **Đồng bộ tài liệu:** Sửa `docs/requirements.md` §7.2 từ `2` sang `8` unit test cases/module đúng đề gốc; toàn bộ ma trận module, 80 dòng endpoint (`75` REST + `/share/movies/{}`), security §3.1, coverage và raw Lighthouse/screenshots lưu tại [docs/evidence/B-11/README.md](evidence/B-11/README.md).

---

## B-12 Demo Dataset & Catalog Seeding Verification (#168)

- **Pure dataset & tooling unit suites:**
  - `cd backend && npx vitest run tests/b12.dataset.unit.test.js tests/b12.tooling.unit.test.js tests/d13-bootstrap.test.js` (`44 / 44` PASS)
  - `cd frontend && npx vitest run --maxWorkers=2 src/features/movies/b12-trailer-poster.test.jsx src/features/movies/movie.xss.test.jsx src/features/movies/movies.test.jsx src/features/admin/admin.test.jsx` (`66 / 66` PASS; distinguishes `Video Minh Họa` vs `Trailer Chính Thức`)
- **Isolated PostgreSQL 17 seed, idempotency, upgrade, API, RBAC & interruption recovery suite:**
  - `TEST_DATABASE_URL=postgres://.../cinema_test npm run test:b12:integration` (also wired into `npm run test:integration` for CI `d04-postgres-integration`).
  - Runs `4 / 4` tests inside isolated scratch schemas on `cinema_test`: verifies fresh counts (`24` quality movies + `1` legacy, `4` CineNova cinemas + `1` legacy, `8` rooms + `1` legacy, `448` B-12 seats + `6` legacy, `104` B-12 showtimes + `1` legacy draft, `312` prices with strict `standard < vip < couple`, `5,968` `showtime_seats`, `8` combos), bidirectional `couple_pair_id` integrity, zero room overlap (`duration + 15m`), `2×` rerun SHA-256 snapshot invariance with Admin edits, couple-seat unpairing & Admin-emptied 0-seat rooms preserved, cancelled-occurrence rerun safety (`0` child inserts), shared `prepareScheduleCandidates` filtering past/ongoing `starts_at < now < ends_at`/mutated-DB/empty-room slots, `rooms` `FOR UPDATE` locking + CAS concurrency guards, PG DB identity verification + `--confirm` gate, exact `RETURNING` apply vs dry-run `planned` counts, transactional rollback safety, real Core HTTP API & Payment Simulator + in-process Mailpit API stand-in (`3/3` stand-in check-ins PASS, `409 TICKET_ALREADY_CHECKED_IN` persisted `'used'`, fail-closed customer retry on lost/corrupted checkpoint, fallback seat & mid-run interruption recovery, exact booking totals & zero duplicate payments), and A-16 `bcrypt-hmac-sha384$v1$` demo account login + scope guards + two-cinema Manager `403 FORBIDDEN_CINEMA_SCOPE` (standalone runner without Mailpit is recorded as `PARTIAL`, and actual B-12 runner with real Mailpit inside Docker Compose is recorded as `NOT VERIFIED` until Compose run log is attached).
- **Full evidence dossier, media provenance, live `360`/`768`/`1280` screenshots, and Role D staging upgrade runbook:** [`docs/evidence/B-12/README.md`](evidence/B-12/README.md).


### A-11 / #117 — bổ sung vòng 10

SHA `532fc48f025c7af32f260c53aad42ef3bba02634`; [ảnh, log và giới hạn](evidence/A-11/responsive/README.md#vòng-10--native-trên-532fc48).

| AC / phạm vi vòng 10 | Kết quả thực tế |
| --- | --- |
| Profile | PASS tên quá dài, số điện thoại sai và liên kết ARIA; lưu còn sau reload. Trường rỗng, lỗi 4xx/5xx và autofill checkout chưa chạy. |
| History | PASS giả 500/retry, lọc `expired` và empty; pagination/loading chưa chạy. Một ví dụ giờ và tiền đã đối chiếu. |
| Detail / ownership | Chưa chạy CTA theo trạng thái, 401/403/404 trên vòng này. |
| Session | PASS reload; kiểm tên khóa storage và thuộc tính cookie, chưa xác minh rotation/logout hay nội dung storage. |
| Hủy | PASS HTTP 200 và thông báo hoàn tiền; 202/503 chưa chạy. |
| Accessibility | PASS focus select qua Tab/Shift+Tab ở 360/768/1280; các control khác và Enter/Space/Esc chưa chạy, không kết luận WCAG toàn bộ. |

CI tại main `8d57521` là SHA khác, không xác nhận HEAD này. Sign-off chưa xác minh – owner A/D; public HTTPS chưa có/chưa xác minh – owner D.


### A-11 / #117 — đợt 4D và 4E native

Chi tiết, các lượt thất bại và giới hạn: [README vòng 10](evidence/A-11/responsive/round10-532fc48/README.md). Source `532fc48`, HEAD 4D `758748c`, HEAD 4E `5dd454a`; khác CI main `8d57521`.

| AC | Đợt 4D và 4E |
| --- | --- |
| Profile | 409/500 mô phỏng PASS, giữ dữ liệu; trường rỗng lưu được; quyết định giữ nguyên vì [schema cho phép null](../shared/validation/user.js#L2) và [form chuyển rỗng thành null](../frontend/src/features/auth/AuthPages.jsx#L347). Autofill checkout 4E chưa xác minh: timeout khi chuyển bước với fixture. |
| History | Loading 4D PASS với phản hồi trì hoãn; 4E PASS 12 booking tổng hợp, 10/trang, hai đầu, giữ filter, kiểm phần đầu thứ tự mỗi trang. |
| Detail / ownership | 4E PASS phần mã HTTP/UI: B GET detail 404, POST cancel 404, GET payment 404; không xác thực GET detail 401; body và GET ticket chưa kiểm. Confirmed có hai CTA; pending/cancelled không có; expired/check-in chưa xác minh. |
| Phiên | Rotation cookie sau reload và xóa tên khóa storage/cookie khi logout PASS trên HTTP local; HTTPS chưa xác minh – owner D. |
| Hủy | 4E PASS 202 giả lập hợp đồng UI; ngắt Payment thật trả 202, đối soát sau phục hồi thành cancelled/refunded. 202 là hành vi hợp lệ khi refund chưa xác nhận; 503 lịch sử khi Core thiếu URL Payment được ghi tại [log dòng 8–9](evidence/A-11/integration-rerun/e2e-117-log.txt#L8), khác ca test contract [503 cấu hình notifier](../backend/tests/booking.cancellation.routes.test.js#L137). |
| Accessibility | 4E PASS Enter phân trang, Enter/Esc dialog và focus trả về sau 500 ms tại 360/768/1280; kiểm tức thời FAIL. Chưa đo contrast bổ sung hay toàn bộ hành trình Tab. |

**Bổ sung 4F cho các dòng trên:** [Evidence vòng 10](evidence/A-11/responsive/round10-532fc48/README.md#đợt-4f--native-2026-12-20), HEAD `b946f7b`, source `532fc48`. Customer/guest checkout, 404 body booking/payment và CTA sau các lệnh cập nhật DB đã đo trong phạm vi ghi ở README; trạng thái expired/used chưa được xác nhận; sửa Customer qua Profile, checkout không có input. Test component kiểm [expired ẩn link](../frontend/src/features/account/BookingPages.test.jsx#L197), [used-ticket ẩn hủy](../frontend/src/features/account/BookingPages.test.jsx#L332). GET /tickets/:bookingId không tồn tại; ownership tra cứu dùng POST lookup/request và verify ([business.js:170](../e2e/fixtures/business.js#L170)) cùng isolation D06/E2E-04 ([booking.spec.js:32](../e2e/tests/integrated/booking.spec.js#L32)). Contrast, Tab/focus toàn diện và HTTPS vẫn chưa xác minh.

## S-04 / #46 — Booking, Payment, Ticket và Guest checkout

**Vòng 8 — tổng hợp toàn #46:** [Sáu AC và từng hành vi tích hợp](evidence/S-04/role-a/acceptance-map.md) có owner, SHA/runtime, trạng thái và action; chưa nghiệm thu toàn issue. D11 callback/Mailpit và D12 restricted theo review D đã có evidence scoped, nhưng SHA và log các job này chưa tự xác minh, runtime tích hợp cuối chưa xác minh. Role A có [ảnh UI synthetic](evidence/S-04/role-a/ui-captures/README.md); video năm flows chưa có/chưa xác minh – owner D, báo cáo/PDF chưa xác minh – owner B. Ảnh tại SHA release cuối chưa xác minh. Dispatch email trong bộ nhớ sau commit là giới hạn thiết kế đã biết, chưa tái hiện bug D11; [D11](d11-business-callers.md) mô tả smoke callback/Mailpit và giới hạn delivery. Không suy ra delivery cloud hay HTTPS từ Mailpit.

[Ma trận nghiệm thu S-04](evidence/S-04/role-a/acceptance-map.md) đối chiếu từng AC và các trường hợp tích hợp bổ sung với test, log, owner và giới hạn. [Evidence Role A](evidence/S-04/role-a/README.md) ghi lần chạy cục bộ trên `8d57521`: 25/25 test của năm file PostgreSQL integration, D-06 1/1, backend 429 test và frontend 173 test. `8387d20` là mốc rà lịch sử, không phải HEAD PR hiện tại hay SHA của lần chạy; unit/component có thể dùng mock.

[D10 E2E run 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) chạy trên `8d57521`. Review Role D báo 16 PASS cho năm business flows; trang job yêu cầu đăng nhập để xem log, nên chưa tự xác minh chi tiết log. `e2e/tests/integrated/booking.spec.js:17-45` và `e2e/fixtures/business.js:79-204` mô tả hai luồng mua Customer/Guest, chọn combo và kiểm tổng tiền, lookup vé và email PNG qua Mailpit, hủy và email hủy. Không suy rộng kết quả Mailpit sang cloud hoặc HTTPS triển khai.

[D10 job #184 50630140559 / 156226842047](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50630140559/job/156226842047) chạy trên `a28cfcd`; review D báo 16 PASS, E2E-03/04 PASS. [Job trước đó 50627077856 / 156217305160](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50627077856/job/156217305160) trên `300f3ce`: review B báo 16 PASS, E2E-03/04 PASS. Trang job yêu cầu đăng nhập; chưa tự đọc log. Bản sửa tài liệu chưa commit, release cuối và staging chưa xác minh. [Candidate trước đó #179](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50608287140/job/156158571689) là run riêng, không phải CI #184.

- Mapping mã nhánh hiện tại: `e2e/fixtures/business.js:55-128` chọn phim/ngày/rạp/suất, ghế, combo, liên hệ Guest hoặc autofill Customer, hold và simulated payment; `:134-204` kiểm history/detail, OTP, QR/email, hủy/refund, email và nhả ghế. `e2e/tests/integrated/booking.spec.js:17-45` gọi hai luồng. PG lost-response, replay, double booking/payment/ticket, ownership/cinema scope và D11/D12 service auth được dẫn riêng trong ma trận; không suy từ một run ra mọi tiêu chí.
- HEAD `a28cfcd` đã đồng bộ main `ebd67ed`; nội dung S-05 của [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) chưa có trên nhánh này. Khi tích hợp cần giữ cả S-05/S-04 – owner nhánh #184.
- GitHub Project #46, link C-06/C-07 và D-05/D-06, các PR sửa lỗi: **chưa có/chưa xác minh – owner cả nhóm**; không coi việc nhắc số issue là đã gắn link vào Project.
- Ảnh UI Customer/Guest đã có tại [captures](evidence/S-04/role-a/ui-captures/README.md), gồm round10 và 4F; source và giới hạn ghi trong [run](evidence/S-04/role-a/ui-captures/round10/run.txt). Video năm luồng **chưa có/chưa xác minh – owner D**; SHA release cuối chưa xác minh.
- Role B đã xác nhận catalog/combo và Admin/Reports trên `8d57521` tại [issue #46](https://github.com/trnt-pyu/Cinema-Booking-System/issues/46); **Role A xác nhận phạm vi bản đồ này** theo giới hạn trong ma trận; nghiệm thu chung A/D **chưa có/chưa xác minh – owner A/D**. Đối chiếu evidence A-11 tại release cuối theo [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179).
- Proxy/HTTPS môi trường triển khai: **chưa xác minh – owner D**. Cảnh báo `X-Forwarded-For` trong fixture được phân tích tại [README S-04](evidence/S-04/role-a/README.md), không phải bằng chứng cấu hình deployment. Checklist và GitHub Project #46: **chưa xác minh – owner cả nhóm**.

## S-05 / #47 — tổng hợp QA (Role A)

[Phân loại target size round 8](evidence/S-05/role-a/responsive-round8/target-size-classification.md), [security matrix chi tiết](evidence/S-05/role-a/security-matrix-3-1.md) và [bug triage](evidence/S-05/role-a/bug-triage.md) ghi phạm vi dữ liệu, action và phần chưa xác minh. Chưa xác nhận WCAG toàn bộ, public HTTPS hay final release; chưa có sign-off chung.

[Ma trận nghiệm thu](evidence/S-05/role-a/acceptance-matrix.md), [security](evidence/S-05/role-a/auth-security-matrix.md) và [coverage/performance](evidence/S-05/role-a/results.md) phân biệt lượt cục bộ `3ba43d4`/`f90f52c` với main `8d57521` và final source còn pending. [Comment #47](https://github.com/trnt-pyu/Cinema-Booking-System/issues/47) của owner B xác nhận 12/12 module ≥8 pure unit, services/API lines 76,50%, list/seat p95 10,80/5,19 ms và initial JS 137,45 KB gzip ở `8d57521`. Role D cho biết đã đọc [D-10 16 PASS](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229), [B-11 93/93, Lighthouse performance 100](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) và [frontend bundle](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520807869); A chưa đọc trực tiếp log CI trong lượt này. Responsive S-03 có phát hiện riêng cần triage; security, tab 04/08/09 và sign-off còn các gate mở như ma trận. Không đóng #47 từ phần Role A.

**Vòng 9 — source `a40de59025c4fc94ca553887987c1321330a2e04` (2026-12-20):** [evidence và giới hạn](evidence/S-05/role-a/acceptance-matrix.md), [raw log benchmark](evidence/S-05/role-a/round9/benchmark.txt). Build JS/CSS theo entry, modulepreload và static imports: 140.398 + 11.465 = 151.863 byte gzip, dưới 256.000 byte; chưa đo network ảnh/font/yêu cầu động. V8 services/API: 1.342/1.342 test, statements 75,40%, lines 76,50%; PostgreSQL integration 197/197; frontend 539/539, riêng HomePage/SeatMap RTL 23/23. B-11 benchmark seed QA, 3 warmup và 20 mẫu tuần tự: list p95 tối đa 17,87 ms, seat 16,29 ms; có plan ANALYZE/BUFFERS và index inventory. `npm audit --omit=dev` hai phía 0 vulnerabilities tại thời điểm chạy. Đây là các phép đo cục bộ theo phạm vi log, không thay CI `8d57521`, browser accessibility, security matrix toàn release hoặc nghiệm thu #47; tab 04/08/09 và HTTPS staging chưa xác minh theo owner trong ma trận.

Khi tích hợp [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) và [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184), cả hai chèn cuối file sau B-12 tại baseline: merge tuần tự, cập nhật nhánh còn lại sau merge, giữ đủ hai section S-05/S-04, kiểm diff/link và chạy lại CI. **Chưa thực hiện** – owner người merge.
