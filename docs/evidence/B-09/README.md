# B-09 – Tổng Hợp Nghiệm Thu, Lịch Sử Đóng Góp & Nội Dung Thuyết Minh Role B

**Phụ trách:** Ngô Trung Nghĩa (`@NgoTrungNghia` / `@ntnghia1612`) – **Role B** (Movie, Showtime, Pricing, Reports & Shared Layouts)  
**Issue liên quan:** `#15` (`B-01`) đến `#23` (`B-09`)  
**Đồng bộ theo `main` tại commit:** `b99d852` *(sau khi hợp nhất PR #81 `B-08`, PR #92 `C-02` và PR #85 `D-06`)*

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
| **#68** | `fix/B-review-rbac` | `#17`, `#19`, `#20`, `#21` | Bổ sung middleware JWT/RBAC (`auth.middleware.js`), khóa phòng `SELECT ... FOR UPDATE` chống race condition trùng lịch, chặn đổi phòng khi có ghế giữ/bán (`409 ROOM_CHANGE_NOT_ALLOWED`), luồng trạng thái chặt (`422 INVALID_STATUS_TRANSITION`), gỡ hardcode `cinemaId`/`localStorage` ở Admin UI, thêm test PostgreSQL `showtime.concurrency-check.mjs` | **MERGED** |
| **#71** | `chore/github-codeowners-and-ci` | Quy trình nhóm | Thiết lập `.github/CODEOWNERS`, workflow tự động đồng bộ cột trạng thái Project #4 (`project-automation.yml` + 7 unit tests) và quy tắc review chéo tại `docs/contributing.md` §6.1 | **MERGED** |
| **#81** | `feat/B-08-perf-a11y` | `#22` (`B-08`) | Tách route-based lazy loading (`344.71 kB` / `107.33 kB` gzip entry), chuẩn hóa shared `<Dialog>` Radix (`ADR-015`), tối ưu a11y/tương phản hướng tới WCAG AA + `MoviePoster` + `vietnam-time.js` UTC+7 & kiểm tra ngày lịch hợp lệ (`ADR-014`), đạt **Lighthouse Desktop Performance 100/100 & Accessibility 100/100** *(automated audit tại `lighthouse-home-integrated.json`)*, bổ sung **22 ảnh responsive** `360/768/1280px` | **MERGED (`d33916d`)** |
| **#83** | `docs/B-09-finalize-docs-coverage` | `#23` (`B-09`) | Đồng bộ `openapi.yaml` / `database.md` / `testing.md`, khai báo `@vitest/coverage-v8` (`test:coverage`), đo lại V8 coverage & latency API phim, bổ sung bản sửa a11y/tương phản B-08 + test hồi quy & tổng hợp nghiệm thu Role B trên `main` (`b99d852`) | **OPEN (In review)** |

---

## 2. Bài Học Kỹ Thuật & Điểm Nhấn Thiết Kế (Phục vụ Vấn Đáp & Tab `01, 03, 05, 08, 09, 12`)

1. **Chống trùng lịch chiếu dưới tải đồng thời (Concurrency & Overlap Detection):**
   - *Vấn đề:* Hai request tạo suất chiếu cùng một phòng chạy song song có thể cùng vượt qua bước `SELECT` kiểm tra trùng giờ nếu không khóa tài nguyên.
   - *Giải pháp (`showtime.repository.js` & `showtime.service.js`):* Mở transaction, khóa dòng phòng chiếu `SELECT id FROM rooms WHERE id = :roomId FOR UPDATE` để tuần tự hóa các thao tác ghi trong cùng một phòng, sau đó kiểm tra giao thoa khoảng thời gian `[starts_at, ends_at + cleaning_buffer_minutes]` trên các suất chiếu hiệu lực (`.whereNot('status', 'cancelled')`). Được kiểm chứng trên PostgreSQL thật tại `tests/integration/showtime.concurrency-check.mjs`.
2. **Bảo vệ toàn vẹn ghế khi cập nhật suất chiếu (`409 ROOM_CHANGE_NOT_ALLOWED`):**
   - Chỉ cho phép đổi `roomId` khi suất chiếu còn ở trạng thái `draft` và chưa có bất kỳ ghế nào ở trạng thái khác `available` (như `held` hoặc `sold`) hay có bản ghi `booking_seats`. Khi đổi phòng hợp lệ, hệ thống tái tạo danh sách `showtime_seats` theo phòng mới trong cùng transaction.
3. **Máy trạng thái vận hành suất chiếu chặt chẽ (`422 INVALID_STATUS_TRANSITION`):**
   - Chỉ cho phép chuyển tiếp một chiều đúng thứ tự: `draft -> on_sale -> started -> completed`; chặn mọi thao tác chỉnh sửa thông tin suất chiếu khi suất đã chuyển sang `started` hoặc `completed`.
4. **Phân quyền Cinema-Scoped RBAC từ JWT Payload (`auth.middleware.js`):**
   - Xác thực chữ ký HMAC-SHA256 (`HS256`), `iss`, `aud` và `exp` qua `jose` (`jwtVerify`) của Bearer token; với tài khoản `manager`, mọi thao tác tạo/sửa suất chiếu, cập nhật bảng giá và truy vấn báo cáo đều bị khóa cứng theo `req.user.cinemaId` trong JWT (không tin tưởng header giả lập từ client).
5. **Tối ưu hiệu năng React SPA, Trợ năng (hướng tới WCAG AA) & Chuẩn hóa Timezone UTC+7 (`B-08` / PR #81):**
   - Dùng `React.lazy` + `Suspense` tách 15+ route/component thứ cấp giúp giảm chunk entry chính từ `537.84 kB` (`153.04 kB` gzip) xuống `344.71 kB` (`107.33 kB` gzip).
   - Giữ `CLS = 0` nhờ khai báo kích thước khung poster `width={300} height={450}` kết hợp `aspect-2/3`, gắn `fetchPriority="high"` cho poster LCP và xử lý `onError` fallback tại `MoviePoster.jsx`.
   - Chuẩn hóa ngày lịch & khung giờ `Asia/Ho_Chi_Minh` (`vietnam-time.js` và `vietnamLocalInputToIso` ở `AdminShowtimesPage.jsx`) để tránh lệch ngày hoặc chấp nhận ngày không tồn tại như `2026-02-30`.
   - *Giới hạn báo cáo trợ năng:* Điểm **Lighthouse Accessibility 100/100** là kết quả **automated audit** trên trang/môi trường đã đo, không tự chứng minh toàn bộ hệ thống đạt chuẩn WCAG AA đầy đủ (các tiêu chí kiểm thử thủ công/screen reader ngoài phạm vi automated audit vẫn cần đánh giá bổ sung).

---

## 3. Hiện Trạng Tích Hợp Liên Module & Các Hạng Mục Chờ Trước Khi Đóng `#23 (B-09)`

*(Đối chiếu GitHub: `docs/evidence/B-09/movie-api-latency.txt` ghi rõ `baseMainCommit: b99d852` — là SHA của `main` sau khi hợp nhất `#81` `B-08`, `#92` `C-02` và `#85` `D-06`; các log backend/integration tại `docs/evidence/B-09/` được chạy trên mốc `b99d852`, còn `docs/evidence/B-09/frontend-tests.txt` cùng toàn bộ 22 ảnh responsive tại `docs/evidence/B-08/` được chạy/chụp lại trên mốc `b99d852 + các chỉnh sửa a11y/tương phản trên PR #83`; riêng báo cáo Lighthouse JSON `B-08` vẫn giữ tại mốc `d33916d`. Không coi các số liệu này là kết quả nghiệm thu sau những thay đổi mới hơn `b99d852` trên `main`.)*

| Hạng mục | Phụ thuộc / PR liên quan | Trạng thái thực tế trên `main` (`b99d852`) | Mốc nghiệm thu |
| --- | --- | --- | --- |
| Hợp nhất bằng chứng Lighthouse 100/100, 22 ảnh responsive & tối ưu `B-08` | **PR #81** (`#22 [B-08]`) | **ĐÃ MERGED** vào `main` (`d33916d`; đã đồng bộ & làm mới 22 ảnh trên `b99d852 + cập nhật a11y PR #83`) | Hoàn tất |
| API Cụm rạp & Phòng chiếu thực (`GET /api/v1/cinemas`, `GET /api/v1/rooms`, `seats`) | **Role A — PR #72 (`[A-05]`)** | **ĐÃ MERGED** trên `main`: `cinema.routes.js` đã phục vụ API thực; `movie.api.js`/`admin.api.js` vẫn giữ fallback mock an toàn cho `MODE=test`/`VITE_DEMO_FALLBACK=true` | Đã tích hợp API rạp/phòng; chờ `A-07` cho RBAC gán rạp |
| Gỡ bộ chọn vai trò giả lập & lấy phiên đăng nhập từ `AuthProvider` | **Role A — PR #80 (`[A-06]`)** | **ĐÃ MERGED** trên `main`: `DashboardLayout.jsx` đã đọc `user` (`role`, `cinemaId`) từ `useAuth()`/`AuthProvider` | Hoàn tất phần `A-06` |
| Quản lý tài khoản nhân viên, gán `cinemaId` (`manager`/`staff`) & xác minh tích hợp RBAC liên module | **Role A — Issue #12 (`[A-07]` / PR `#91`)** | **ĐANG CHỜ** (`PR #91` đang mở ở trạng thái `CHANGES_REQUESTED` trên GitHub) | Milestone `S-03` (`#45`) |
| Schema ràng buộc ghế (`sold`), cặp ghế đôi & state machine Booking/Payment | **Role C — PR #82 / #90 (`[C-01]`)** | **ĐÃ MERGED** trên `main`: ERD (`docs/database.md`), `docs/openapi.yaml` và các migration `c01`/`c02` đã có trên `main`; `showtime.concurrency-check.mjs` và `report.repository.js` đã đồng bộ dùng trạng thái `sold` | Hoàn tất phần thiết kế `C-01` |
| SeatMap UI Foundation (mock data) | **Role C — PR #92 (`[C-02]`)** | **ĐÃ MERGED** vào `main` (`7ed3ad3`); `SeatMap.test.jsx` (`18` tests) PASS | Hoàn tất phần UI `C-02` |
| Nghiệm thu luồng đặt vé, giữ/chọn ghế backend thật, thanh toán & báo cáo doanh thu trên đơn đặt vé thật | **Role C — Issue #26–#30 (`[C-03]`..`[C-07]`)** | **ĐANG CHỜ**: trên `main` (`b99d852`), `booking.routes.js` còn trả `501` (`PR #95 [C-03]` đang mở ở trạng thái Draft/`CHANGES_REQUESTED`) | Milestone `S-04` (`#46`) & `S-05` (`#47`) |
| Hotfix bảo mật & rate-limit tra cứu vé D-06 | **Role D — PR #85 (`[D-06]`)** | **ĐÃ MERGED** vào `main` (`b99d852`): đã đồng bộ và chạy lại `ticket.lookup.test.js` (`6/6`), `ticket.routes.test.jsx` (`3/3`) và `ticket.lookup-check.mjs` (`PASS`) | Hoàn tất phần `D-06` |
| Cập nhật & chốt báo cáo tổng kết trên Google Docs (Tabs `01, 03, 05, 08, 09, 11, 12`) | Link Google Docs chung của nhóm | Đã chuẩn bị nội dung & bằng chứng đồng bộ `main` `b99d852`; cần cập nhật lại bảng nghiệm thu cuối sau khi `A-07`, `C-03`..`C-07`, `D-07` hoàn tất | Trước mốc `S-06` (`#48`) |

---

## 4. Tóm Tắt Kết Quả Kiểm Chứng Sau Đồng Bộ `main` (`b99d852`) & Giới Hạn Phạm Vi

- **Backend Lint & Unit/Contract Tests (`backend/ci`):** `npm run lint` PASS; `vitest run` đạt **`160 / 160` PASS** (`16` files; trong đó Role B: **`80` tests** = `movie.test.js` `37` + `showtime.test.js` `27` + `report.test.js` `16`).
- **Backend V8 Coverage (`docs/evidence/B-09/backend-tests-and-coverage.txt`, tái lập bằng `cd backend && npm ci && npm run test:coverage` với `@vitest/coverage-v8`):**
  - Toàn Backend (`All files`): **`60.36%` Statements | `50.65%` Branches | `60.49%` Functions | `62.04%` Lines** *(Lưu ý: `Branches` toàn Backend hiện là `50.65% < 60%`; cần phân biệt rõ các chỉ số này khi báo cáo).*
  - Các module Role B: `movie` (**`84.26%` Stmts | `76.08%` Branch | `84.37%` Funcs | `85.08%` Lines**), `report` (**`81.70%` Stmts | `55.44%` Branch | `82.60%` Funcs | `83.33%` Lines**), `showtime` (**`64.85%` Stmts | `56.29%` Branch | `62.06%` Funcs | `65.68%` Lines**), `auth.middleware.js` (**`81.25%` Stmts | `75.75%` Branch | `100.00%` Funcs | `83.33%` Lines**), `vietnam-time.js` (**`91.66%` Stmts | `85.71%` Branch | `100.00%` Funcs | `100.00%` Lines**).
- **PostgreSQL Integration Tests trên `cinema_test` (`docs/evidence/B-09/backend-integration.txt`):** `npm run test:integration` **`15 / 15` PASS** (9 files, bao gồm `showtime.concurrency-check.mjs`) + `npm run test:d06:integration` **`1 / 1` PASS** (gồm bản `#85` tại `b99d852`) = **`16 / 16` PASS**.
- **Frontend Lint, Unit Tests & Production Build (`docs/evidence/B-09/frontend-tests.txt`, trên `b99d852 + cập nhật a11y PR #83`):** `npm run lint` PASS; `vitest run` đạt **`106 / 106` PASS** (`18` files); `vite build` PASS (`index-Co8hNuUu.js` **`344.79 kB` / `107.36 kB` gzip**).
- **Movie API Latency (`docs/evidence/B-09/movie-api-latency.txt`):** `GET /api/v1/movies?page=1&limit=10` đạt `min 2.55 ms` · `avg 3.71 ms` · `p95 6.11 ms` · `max 8.75 ms` (`< 200 ms`). *Phạm vi:* `20` mẫu tuần tự từ một client local (`127.0.0.1`) tới PostgreSQL 17 `cinema_dev` sau 1 lượt warmup; **không** suy rộng thành kết quả load testing đồng thời hay hiệu năng cloud production.
