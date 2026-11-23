# B-09 – Tổng Hợp Nghiệm Thu, Lịch Sử Đóng Góp & Nội Dung Thuyết Minh Role B

**Phụ trách:** Ngô Trung Nghĩa (`@NgoTrungNghia` / `@ntnghia1612`) – **Role B** (Movie, Showtime, Pricing, Reports & Shared Layouts)  
**Issue liên quan:** `#15` (`B-01`) đến `#23` (`B-09`)

---

## 1. Tổng Hợp Pull Requests & Commits Của Role B (Phục vụ Google Docs Tab `11 - Git History & Contributions`)

| PR | Branch | Issue | Nội dung chính | Trạng thái |
| --- | --- | --- | --- | --- |
| **#50** | `feat/B-01-schema-and-api-contract` | `#15` (`B-01`) | Thiết kế schema `movies`, `showtimes` (`cleaning_buffer_minutes` 15p), `prices`, ERD và API Contract Role B | **MERGED** |
| **#51** | `feat/B-02-shared-layouts` | `#16` (`B-02`) | Xây dựng `PublicLayout`, `DashboardLayout`, cây định tuyến `router.jsx` và `layouts.test.js` | **MERGED** |
| **#52** | `docs/S-02-architecture-and-decisions` | `#43`, `#44`, `#15` | Hoàn thiện tài liệu kiến trúc SOA 3 dịch vụ, `api-contract.md`, `openapi.yaml` 3.1.0, `database.md`, `decisions.md` | **MERGED** |
| **#53 / #54** | `feat/B-03-movie-api` | `#17` (`B-03`) | Triển khai Movie CRUD, Search Autocomplete, Filters, Pagination, Seed 5 phim Việt Nam và `movie.test.js` | **MERGED** |
| **#55** | `feat/B-04-showtime-pricing` | `#19` (`B-05`) | Triển khai Showtime CRUD, Pricing 3 loại ghế (`standard`, `vip`, `couple`), chống trùng lịch `+15p` (`409 SHOWTIME_OVERLAP`) và `showtime.test.js` | **MERGED** |
| **#56** | `feat/B-07-reports-api` | `#21` (`B-07`) | Triển khai Reporting APIs (`/reports/revenue`, `/reports/occupancy`) với phân quyền Cinema-Scoped RBAC và `report.test.js` | **MERGED** |
| **#57** | `feat/B-06-movie-catalog-ui` | `#18` (`B-04`) | Giao diện khách hàng: `HomePage`, `MovieListPage`, `MovieDetailPage`, `MovieSearchBar`, `MovieFilters`, `MovieBadges` và `movies.test.jsx` | **MERGED** |
| **#58** | `feat/B-08-admin-management-ui` | `#20`–`#23` (`B-06`..`B-09`) | Giao diện Quản trị Admin (`AdminMoviesPage`, `AdminShowtimesPage`, `AdminPricesPage`, `AdminReportsPage`), `admin.test.jsx` và tài liệu kiểm thử ban đầu | **MERGED** |
| **#61** | `fix/D-B-real-api-qa` | `#18`, `#20`, `#21`, `#23` | Phối hợp với Role D sửa lỗi tích hợp Frontend/API thực tế, bộ lọc ngày giờ và xử lý lỗi API | **MERGED** |
| **#68** | `fix/B-review-rbac` | `#17`, `#19`, `#20`, `#21` | Bổ sung middleware JWT/RBAC (`auth.middleware.js`), khóa phòng `SELECT ... FOR UPDATE` chống race condition trùng lịch, chặn đổi phòng khi có ghế giữ/đặt (`409 ROOM_CHANGE_NOT_ALLOWED`), luồng trạng thái chặt (`422 INVALID_STATUS_TRANSITION`), gỡ hardcode `cinemaId`/`localStorage` ở Admin UI, thêm test PostgreSQL `showtime.concurrency-check.mjs` | **MERGED** |
| **#71** | `chore/github-codeowners-and-ci` | Quy trình nhóm | Thiết lập `.github/CODEOWNERS`, workflow tự động đồng bộ cột trạng thái Project #4 (`project-automation.yml` + 7 unit tests) và quy tắc review chéo tại `docs/contributing.md` §6.1 | **MERGED** |
| **#81** | `feat/B-08-perf-a11y` | `#22` (`B-08`) | Tách route-based lazy loading (`107.68 kB` gzip entry), sửa WCAG AA a11y + `Dialog` + `MoviePoster`, đạt **Lighthouse Desktop Performance 100/100 & Accessibility 100/100**, bổ sung 17 ảnh responsive `360/768/1280px` | **OPEN (In review)** |

---

## 2. Bài Học Kỹ Thuật & Điểm Nhấn Thiết Kế (Phục vụ Vấn Đáp & Tab `01, 03, 05, 08, 09, 12`)

1. **Chống trùng lịch chiếu dưới tải đồng thời (Concurrency & Overlap Detection):**
   - *Vấn đề:* Hai request tạo suất chiếu cùng một phòng chạy song song có thể cùng vượt qua bước `SELECT` kiểm tra trùng giờ nếu không khóa tài nguyên.
   - *Giải pháp (`showtime.repository.js` & `showtime.service.js`):* Mở transaction, khóa dòng phòng chiếu `SELECT id FROM rooms WHERE id = :roomId FOR UPDATE` để tuần tự hóa các thao tác ghi trong cùng một phòng, sau đó kiểm tra giao thoa khoảng thời gian `[starts_at, ends_at + cleaning_buffer_minutes]` trên các suất chiếu hiệu lực (`.whereNot('status', 'cancelled')`). Được kiểm chứng trên PostgreSQL thật tại `tests/integration/showtime.concurrency-check.mjs`.
2. **Bảo vệ toàn vẹn ghế khi cập nhật suất chiếu (`409 ROOM_CHANGE_NOT_ALLOWED`):**
   - Chỉ cho phép đổi `roomId` khi suất chiếu còn ở trạng thái `draft` và chưa có bất kỳ ghế nào ở trạng thái khác `available` hay có bản ghi `booking_seats`. Khi đổi phòng hợp lệ, hệ thống tái tạo danh sách `showtime_seats` theo phòng mới trong cùng transaction.
3. **Máy trạng thái vận hành suất chiếu chặt chẽ (`422 INVALID_STATUS_TRANSITION`):**
   - Chỉ cho phép chuyển tiếp một chiều đúng thứ tự: `draft -> on_sale -> started -> completed`; chặn mọi thao tác chỉnh sửa thông tin suất chiếu khi suất đã chuyển sang `started` hoặc `completed`.
4. **Phân quyền Cinema-Scoped RBAC từ JWT Payload (`auth.middleware.js`):**
   - Xác thực chữ ký HMAC-SHA256 (`HS256`) và hạn `exp` của Bearer token; với tài khoản `manager`, mọi thao tác tạo/sửa suất chiếu, cập nhật bảng giá và truy vấn báo cáo đều bị khóa cứng theo `req.user.cinemaId` trong JWT (không tin tưởng header giả lập từ client).
5. **Tối ưu hiệu năng React SPA & Trợ năng WCAG AA (`B-08` / PR #81):**
   - Dùng `React.lazy` + `Suspense` tách 13 route thứ cấp giúp giảm chunk entry chính từ `537.84 kB` xuống `344.56 kB` (`107.68 kB` gzip).
   - Giữ `CLS = 0` nhờ khai báo kích thước khung poster `width={300} height={450}` kết hợp `aspect-2/3`, gắn `fetchPriority="high"` cho poster LCP và xử lý `onError` fallback tại `MoviePoster.jsx`.

---

## 3. Hạng Mục Liên Module Đang Chờ Role Khác Trước Khi Đóng Cuối Cùng `#23 (B-09)`

| Hạng mục | Phụ thuộc vào | Trạng thái hiện tại | Mốc nghiệm thu |
| --- | --- | --- | --- |
| Merge bằng chứng Lighthouse 100/100 & 17 ảnh responsive của `B-08` vào `main` | Reviewer duyệt & merge **PR #81** (`#22 [B-08]`) | PR #81 đã mở, CI & bằng chứng đầy đủ | Ngay khi PR #81 merge |
| Bộ lọc Cụm rạp / Phòng chiếu gọi API thực (`GET /api/v1/cinemas`, `GET /api/v1/rooms`) | **Role A** hoàn thiện và merge **Issue #10 (`[A-05]`) / PR #72** | Trên `main`, `cinema.routes.js` còn trả `501`; UI Role B đang dùng dev fallback an toàn | Milestone `S-03` (`#45`) |
| Bỏ bộ chọn vai trò giả lập trên header `DashboardLayout.jsx` | **Role A** hoàn thiện UI Đăng nhập & RBAC (**Issue #11 `[A-06]`**, **#12 `[A-07]`**) | `admin.api.js` đã đọc role/cinemaId từ JWT in-memory | Milestone `S-03` (`#45`) |
| Nghiệm thu luồng chuyển sang chọn ghế (`/booking/demo?showtimeId=...`) và Báo cáo doanh thu trên đơn đặt vé thật | **Role C** triển khai Booking & Payment (**Issue #24–#30 `[C-01]`..`[C-07]`**) | Trên `main`, `booking.routes.js` còn trả `501`; `report.repository.js` đã truy vấn bảng `bookings`/`showtime_seats` thật trong PostgreSQL | Milestone `S-04` (`#46`) & `S-05` (`#47`) |
| Điền nội dung vào Google Docs báo cáo chung (Tabs `01, 03, 05, 08, 09, 11, 12`) | Link Google Docs chung của nhóm | Toàn bộ nội dung, bảng số liệu và ảnh đã chuẩn bị sẵn tại `docs/testing.md`, `docs/evidence/B-08/` và file này | Trước mốc `S-06` (`#48`) |
