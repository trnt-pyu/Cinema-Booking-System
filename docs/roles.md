# Team Responsibilities & Code Ownership

**Dự án:** Cinema Ticket Booking System  
**Số thành viên hiện tại** 3

Nhóm hiện có 3 thành viên. Role A @thandan1241, Role B @ntnghia1612, Role D @trnt-pyu. Role C @ciroz217 đã rời nhóm. Role D nhận phần Booking/Payment còn lại và trực tiếp hoàn thiện S08. Giữ nguyên attribution của Role C trên các commit, PR và tài liệu lịch sử. Chưa có bằng chứng giảng viên chấp thuận ngoại lệ quy mô nhóm.

**Kế hoạch:** 28 ngày  

## Phân công và review hiện tại

| Phụ trách | Phạm vi | Người review độc lập |
| --- | --- | --- |
| A · @thandan1241 | Tài khoản, rạp, phân quyền và UI dùng chung | B hoặc D |
| B · @ntnghia1612 | Phim, lịch, giá, báo cáo và layout | A hoặc D |
| D · @trnt-pyu | Đặt vé, thanh toán, vé, email, check-in, hạ tầng và S08 | A hoặc B |

Các mục 1–2 ghi nhận phân công gốc. Mục 3–5 mô tả phối hợp hiện tại. [Quy trình review](contributing.md) và [CODEOWNERS](../.github/CODEOWNERS) phân công người duyệt khác tác giả. S08 cần cả A và B duyệt đúng SHA khi đủ điều kiện.

## 1. Phân công thành viên ban đầu theo #43

| Role | Thành viên | Phạm vi chính | Estimate |
|---|---|---|---|
| A | Đan Thần (@thandan1241) | Authentication, Cinema, RBAC, Shared Design System | 28 ngày (A-01 đến A-09) |
| B | Ngô Trung Nghĩa (@NgoTrungNghia / @ntnghia1612) | Movie, Showtime, Pricing, Reports, Layout | 28 ngày (B-01 đến B-09) |
| C | Hoàng Anh (@ciroz217) | Booking, SeatMap, Seat Hold, Payment, Checkout | 28 ngày (C-01 đến C-09) |
| D | Trâm (@trnt-pyu) | Ticket, Check-in, Email, Docker, CI/CD, Cloud, Logging | 28 ngày (D-01 đến D-10) |

> **Ghi chú khung kế hoạch 28 ngày:** Thời gian 28 ngày là khung kế hoạch triển khai, phối hợp, tích hợp, kiểm thử và nghiệm thu của từng Role (không phải tổng effort của toàn bộ Issues hay thời gian tuần tự 4 Role); estimate chi tiết từng Issue được theo dõi riêng trên GitHub Project. Cả 4 thành viên (Role D `@trnt-pyu`, Role B `@ntnghia1612`, Role A `@thandan1241`, Role C `@ciroz217`) đã xác nhận phạm vi, khung 28 ngày, Definition of Done và quy tắc phối hợp tại Issue `#43`.

Mỗi thành viên chịu trách nhiệm chính cho module của mình, bao gồm phần backend, frontend liên quan, cơ sở dữ liệu, API Contract, kiểm thử và tài liệu. Các phần tích hợp chung cần được review bởi những người có liên quan.

## 2. Chi tiết trách nhiệm ban đầu

### Role A – Authentication, Cinema & Shared UI

**Issues:** A-01 đến A-09.

Phụ trách:

- Thiết kế và hoàn thiện dữ liệu Users, Cinemas, Rooms, Seats.
- API đăng ký, đăng nhập, xác thực email, refresh token và logout.
- JWT authentication, RBAC và kiểm tra phạm vi cụm rạp.
- API quản lý cụm rạp, phòng chiếu, sơ đồ ghế và người dùng.
- Giao diện đăng ký, đăng nhập, hồ sơ và quản trị rạp.
- Shared Design System: theme, màu sắc, component sử dụng chung.
- Kiểm thử bảo mật và tài liệu Auth/Cinema.

**Code ownership chính:**

- `backend/src/modules/auth/`
- `backend/src/modules/cinema/`
- `backend/db/migrations/20261111000100_auth_cinema.cjs`
- `frontend/src/features/auth/`
- `frontend/src/components/common/`
- Shared Design System và các phần CSS dùng chung đã được nhóm phân quyền.

**Phụ thuộc cần phối hợp:** B cung cấp Showtime; C sử dụng dữ liệu User/Cinema/Seat; D sử dụng authentication và cinema scope cho Ticket/Check-in.

### Role B – Movie, Showtime, Pricing & Frontend Layout

**Issues:** B-01 đến B-09.

Phụ trách:

- Thiết kế dữ liệu Movies, Showtimes, Prices.
- API quản lý phim, lịch chiếu, bảng giá.
- Tìm kiếm phim, autocomplete, lọc theo rạp/ngày/định dạng/giờ.
- Kiểm tra trùng lịch suất chiếu trong cùng phòng.
- Giao diện danh sách phim, chi tiết phim, lịch chiếu.
- PublicLayout và DashboardLayout.
- Giao diện quản trị lịch chiếu, giá vé.
- Vận hành suất chiếu, báo cáo và thống kê theo phạm vi quyền.
- Kiểm tra responsive, accessibility và hiệu năng frontend.
- Kiểm thử và tài liệu Movie/Showtime.

**Code ownership chính:**

- `backend/src/modules/movie/`
- `backend/src/modules/showtime/`
- `backend/src/modules/report/`
- `backend/db/migrations/20261111000200_movie_showtime.cjs`
- `frontend/src/features/movies/`
- `frontend/src/features/admin/AdminMoviesPage.jsx`, `AdminShowtimesPage.jsx`, `AdminPricesPage.jsx`, `AdminReportsPage.jsx`, `AdminPlaceholder.jsx`, `admin.api.js` *(các trang Admin thuộc Movie, Showtime, Pricing và Reports; không bao gồm Cinema/User Management của Role A hay vận hành Check-in/System của Role D)*
- `frontend/src/layouts/`

**Phụ thuộc cần phối hợp:** A cung cấp Cinema/Room và RBAC; C cần Showtime, giá vé và dữ liệu suất chiếu; D cần Showtime để kiểm tra tính hợp lệ của vé.

**Trạng thái & Blocker Role B:**
- Đã hoàn tất phạm vi triển khai nội bộ của Role B (`B-01`..`B-09`: Movie, Showtime, Pricing, Reports theo UTC+7, Cinema-scoped RBAC trên `showtime`/`report`/Admin UI, Layouts, Perf & A11y, OpenAPI/coverage evidence).
- Hạng mục liên module đang mở PR chờ review & tích hợp vào `main` (chưa đóng hoàn toàn luồng liên Role): `A-07` (PR `#91` — quản lý nhân viên `/api/v1/admin/users`, `staff_assignments` đa rạp & live RBAC `cinemaIds`), `C-03`..`C-07` (PR `#95`, `#102`..`#105` — thay thế stub `501` ở `booking.routes.js` & `payment-service` để có dữ liệu đặt vé thật cho báo cáo doanh thu/lấp đầy), `D-07` (`#88`), `D-08` (`#97`), `D-09` (`#98`), và `D-10` (`#99`).

### Role C – Booking, Seat Reservation & Payment

**Issues:** C-01 đến C-09.

Phụ trách:

- Thiết kế dữ liệu và trạng thái Seat, Booking, Payment.
- API trạng thái ghế theo suất chiếu.
- Cơ chế giữ ghế, hết hạn và chống đặt trùng ghế.
- Tạo Booking cho Customer và Guest.
- Chọn bắp nước, tính tổng tiền và lưu chi tiết đơn.
- Thanh toán giả lập, xử lý thành công/thất bại.
- Xử lý idempotency khi xác nhận Booking/Payment.
- Giao diện SeatMap, Booking, Checkout và Payment.
- Lịch sử đặt vé của Customer, quản lý đặt chỗ theo quyền.
- Kiểm thử transaction, concurrency và tài liệu Booking/Payment.

**Code ownership chính:**

- `backend/src/modules/booking/`
- `backend/db/migrations/20261111000300_booking.cjs`
- `frontend/src/features/booking/`

**Phụ thuộc cần phối hợp:** A cung cấp User/Cinema/Seat; B cung cấp Showtime/Price; D nhận dữ liệu Booking đã xác nhận để phát hành vé.

### Role D – Ticketing, Check-in & DevOps

**Issues:** D-01 đến D-10.

Phụ trách:

- Kiểm tra Foundation, Docker Compose và môi trường phát triển chung.
- Thiết kế Ticket Contract và dữ liệu Ticket/Check-in.
- Phát hành vé sau khi Booking/Payment hợp lệ.
- Sinh và xác minh mã QR; chống sử dụng vé nhiều lần.
- API tra cứu vé cho Guest, giao diện vé và gửi email.
- API và giao diện Staff Check-in, kiểm tra quyền theo cụm rạp.
- Cấu hình GitHub Actions CI, lint/test/build.
- Logging, API hardening và bảo mật giao tiếp server-to-server.
- Triển khai frontend, backend, PostgreSQL lên cloud.
- Kiểm thử E2E, tài liệu deployment và bằng chứng CI/CD.

**Code ownership chính:**

- `backend/src/modules/ticket/`
- `backend/db/migrations/20261111000400_ticket.cjs`
- `frontend/src/features/tickets/`
- `docker-compose.yml`
- `frontend/Dockerfile`, `backend/Dockerfile`
- `.github/workflows/`
- Các tài liệu vận hành và triển khai.

**Phụ thuộc cần phối hợp:** A cung cấp xác thực, quyền và thông tin rạp; B cung cấp dữ liệu suất chiếu; C cung cấp Booking đã xác nhận và kết quả Payment.

## 3. Phụ thuộc giữa các module

| Bên cung cấp | Bên sử dụng | Nội dung cần thống nhất |
|---|---|---|
| A | B | Cinema ID, Room ID, cấu trúc phòng và quyền Manager |
| A | D | User ID, Seat ID, Cinema/Room và dữ liệu ghế |
| A | D | JWT, RBAC, Staff assignment, Cinema scope |
| B | D | Showtime ID, trạng thái suất chiếu, giá và loại ghế |
| B | D | Showtime ID, thời gian chiếu và trạng thái vận hành |
| D | B | Booking ID, trạng thái confirmed, mã đặt chỗ, danh sách ghế đã mua |
| D | A, B | Quy tắc phát hành Ticket, xử lý request lặp và trạng thái phát hành |
| D | A/B | Docker, CI, môi trường, cấu hình và quy trình tích hợp |

Các dữ liệu truyền giữa module phải sử dụng contract thống nhất. Không tự thay đổi kiểu dữ liệu, tên trường, endpoint hoặc trạng thái nghiệp vụ khi các module khác đang sử dụng.

## 4. Phân công theo 5 luồng demo

| Luồng | Phụ trách chính | Phối hợp |
|---|---|---|
| 1. Admin thiết lập hệ thống | A, B | D |
| 2. Customer đăng ký/xác thực/đăng nhập | A | D (môi trường và email nếu cần) |
| 3. Customer đặt vé/thanh toán/nhận vé | D | A, B |
| 4. Guest đặt vé/nhận vé/tra cứu | D | A, B |
| 5. Manager vận hành suất chiếu, Staff check-in | B, D | A |

Người phụ trách chính chịu trách nhiệm chuẩn bị chức năng và test case. Các phần phụ thuộc phải được tích hợp trước khi quay video demo.

## 5. Quy tắc làm việc trên GitHub

- Mỗi công việc được theo dõi bằng một GitHub Issue.
- Mỗi thành viên làm việc trên feature branch, không phát triển trực tiếp trên `main`.
- Đặt tên branch theo Issue, ví dụ: `feat/A-03-auth`, `feat/C-04-seat-hold`, `feat/D-05-ticket`.
- Commit rõ nội dung thay đổi: `feat`, `fix`, `test`, `docs`, `chore`.
- Mỗi Pull Request nêu Issue liên quan, thay đổi chính, cách kiểm tra và kết quả test.
- Người tạo Pull Request không tự merge khi chưa được review.
- Thay đổi shared files phải thông báo cho các owner liên quan trước khi merge.
- Không commit `.env`, khóa bí mật, mật khẩu, `node_modules`, file build và dữ liệu nhạy cảm.
- Mọi thay đổi API/DB quan trọng phải cập nhật tài liệu và được các module phụ thuộc review.
- Các migration đã chạy trên database chung không được tự ý chỉnh sửa gây mất tương thích; dùng migration mới khi cần.

**Các file cần phối hợp trước khi sửa:** `backend/src/app.js`, `frontend/src/app/router.jsx`, `frontend/src/styles/globals.css`, `docs/api-contract.md`, `docs/openapi.yaml`, các migration có quan hệ giữa module và các cấu hình hạ tầng dùng chung.

## 6. Phân kỳ trong kế hoạch 28 ngày

| Giai đoạn | Công việc và mốc tích hợp |
|---|---|
| D1–D4 | Rà soát Foundation, phân công, schema, API Contract, UI, Docker và CI. Nghiệm thu tại S-02. |
| D5–D9 | Triển khai và tích hợp Authentication, Cinema, Movie, Showtime. Nghiệm thu tại S-03. |
| D10–D16 | Triển khai và tích hợp Booking, Payment, Ticket, Guest Checkout. Nghiệm thu tại S-04. |
| D17–D21 | Rà soát chức năng, phân quyền, bảo mật, kiểm thử, hiệu năng và responsive tại S-05. |
| D22–D28 | Hoàn tất tích hợp liên module, kiểm thử E2E, deployment cloud, báo cáo và video demo tại S-06. |

Đây là phân kỳ để theo dõi backlog 28 ngày. Ngày lịch cụ thể và công việc song song của từng thành viên cần được đối chiếu với từng Issue và xác nhận trong GitHub Project.

## 7. Tiến độ và xác nhận

Mỗi thành viên cần cập nhật:

- Tên và GitHub username.
- Issues được phân công.
- Estimate của từng Issue.
- Status, Priority, Target Date.
- Link Pull Request, test evidence và phần Google Docs liên quan.
- Blocker, phụ thuộc và thay đổi phạm vi nếu phát sinh.

Nhóm chỉ coi phân công hoàn tất khi cả ba thành viên hiện tại nhận đúng phạm vi, biết các đầu vào cần lấy từ người khác và xác nhận quy tắc làm việc chung.
