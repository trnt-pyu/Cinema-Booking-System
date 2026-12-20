# Requirements – Cinema Ticket Booking System

**Môn học:** Web Application Development  
**Tên dự án:** Cinema Ticket Booking System  
**Nhóm thực hiện:** 4 thành viên (Role A, B, C, D)  
**Kế hoạch:** 28 ngày  

## 1. Mục tiêu và phạm vi

Xây dựng website đặt vé xem phim trực tuyến cho một chuỗi rạp chiếu phim tại Việt Nam. Người dùng có thể tìm phim, xem lịch chiếu, chọn ghế, chọn bắp nước, thanh toán giả lập và nhận vé điện tử. Hệ thống hỗ trợ khách không có tài khoản, khách hàng đã đăng ký, nhân viên rạp, quản lý rạp và quản trị viên.

Ngoài các chức năng nghiệp vụ, đồ án phải đáp ứng các yêu cầu về kiến trúc web, React SPA, REST API, PostgreSQL, xác thực và phân quyền, kiểm thử, bảo mật, responsive, Docker và triển khai cloud.

Bốn Role A/B/C/D là cách chia công việc của nhóm phát triển, không phải bốn vai trò người dùng trong hệ thống.

## 2. Vai trò người dùng

| Vai trò | Mô tả | Quyền chính |
|---|---|---|
| Guest | Khách chưa đăng nhập | Xem phim, lịch chiếu, tìm kiếm, đặt vé không cần tài khoản, tra cứu và hủy vé bằng mã đặt chỗ theo chính sách |
| Customer | Người dùng đã đăng ký và xác thực email | Có quyền của Guest, quản lý hồ sơ, xem lịch sử và thông tin đặt vé |
| Staff | Nhân viên được gán cho một cụm rạp | Soát vé, xem danh sách khán giả của các suất chiếu trong cụm rạp được phân công |
| Manager | Người quản lý một cụm rạp | Có quyền của Staff, quản lý suất chiếu, xem đặt chỗ và báo cáo của cụm rạp mình |
| Admin | Người quản lý toàn hệ thống | Quản lý cụm rạp, phòng chiếu, phim, bảng giá, suất chiếu, đặt chỗ, người dùng và báo cáo toàn hệ thống |

Mọi endpoint cần bảo vệ phải kiểm tra quyền trên server. Staff và Manager không được truy cập dữ liệu của cụm rạp khác chỉ bằng cách thay đổi ID hoặc URL.

## 3. Yêu cầu chức năng bắt buộc

### 3.1. Tài khoản và phân quyền

- Đăng ký, đăng nhập, đăng xuất và xác thực email cho Customer.
- Quản lý hồ sơ cá nhân và lịch sử đặt vé.
- Xác thực bằng JWT, refresh token và phân quyền theo vai trò.
- Admin quản lý tài khoản và phân công Staff/Manager cho cụm rạp.
- Guest vẫn có thể đặt vé mà không cần tạo tài khoản.

### 3.2. Quản lý rạp, phim và suất chiếu

- Admin quản lý cụm rạp, phòng chiếu và sơ đồ ghế.
- Hỗ trợ ghế thường, VIP và ghế đôi (ghế đôi bắt buộc phải được đặt và giữ theo cặp nguyên tử, không bán lẻ).
- Admin quản lý phim, thông tin phim, bảng giá và suất chiếu.
- Manager quản lý lịch chiếu và vận hành suất chiếu thuộc cụm rạp được phân công.
- Kiểm tra để tránh trùng lịch chiếu trong cùng một phòng (thời gian chiếm phòng = thời lượng phim + 15 phút dọn vệ sinh).
- Hỗ trợ các trạng thái vận hành suất chiếu: `draft`, `on_sale`, `started`, `completed`.
- Khách tìm phim bằng từ khóa có gợi ý tự động, lọc theo rạp, ngày, định dạng (2D, 3D, IMAX) và khung giờ.

### 3.3. Đặt vé và thanh toán

- Hiển thị sơ đồ ghế và trạng thái ghế theo suất chiếu theo thời gian thực.
- Cho phép chọn ghế, chọn bắp nước và tính tổng tiền tự động.
- **Cơ chế giữ ghế nguyên tử (Atomic Seat Hold):** Thời gian giữ ghế tối đa là **10 phút** (600 giây). Hết 10 phút mà chưa thanh toán, hệ thống tự động giải phóng ghế về `available` và hủy booking.
- Ngăn chặn tuyệt đối việc hai khách cùng đặt thành công một ghế thông qua cơ chế khóa dòng DB transaction (`SELECT ... FOR UPDATE`).
- Ghế đôi (`couple seat`) bắt buộc phải được chọn và giữ theo cặp nguyên tử; không cho phép mua lẻ một ghế trong cặp.
- Customer (có JWT) và Guest (không cần tài khoản, cung cấp email/SĐT) đều có thể thực hiện checkout.
- Thanh toán qua cổng thanh toán giả lập (Payment Simulator) tại `payment-service:3001`, hỗ trợ mô phỏng trường hợp thành công và thất bại.
- Bắt buộc kiểm soát tính lũy nghiệm qua header `Idempotency-Key` (UUID) để ngăn chặn trừ tiền hoặc tạo vé 2 lần khi click đúp.
- Chỉ xác nhận booking và phát hành vé khi giao dịch thanh toán thành công (`succeeded`).
- **Chính sách hủy vé & hoàn tiền:** Khách hàng (hoặc Guest có xác minh email/mã vé) được phép hủy vé đối với đơn `confirmed` chưa check-in **trước giờ chiếu tối thiểu 120 phút** (`starts_at - now >= 2 giờ`). Hệ thống hoàn tiền 100% qua cổng thanh toán và lập tức giải phóng ghế về trạng thái `available`. Từ chối yêu cầu hủy nếu cách giờ chiếu dưới 120 phút (HTTP 422).

### 3.4. Vé điện tử và soát vé

- Phát hành vé điện tử sau khi booking được xác nhận.
- Vé có mã QR và được gửi qua email.
- Guest tra cứu vé bằng mã đặt chỗ.
- Customer xem thông tin vé và lịch sử đặt vé.
- Staff kiểm tra vé, thực hiện check-in và xem danh sách khán giả trong cụm rạp được phân công.
- Ngăn việc sử dụng lại vé đã check-in hoặc vé không hợp lệ.

### 3.5. Báo cáo và thống kê

- Thống kê doanh thu, số vé bán và tỷ lệ lấp đầy.
- Cho phép xem thống kê theo phim, rạp và khoảng thời gian.
- Manager chỉ xem dữ liệu trong phạm vi cụm rạp được quản lý; Admin xem dữ liệu toàn hệ thống.

## 4. Năm luồng nghiệp vụ chính để demo

### Luồng 1 – Thiết lập hệ thống

Admin đăng nhập → tạo cụm rạp → tạo phòng chiếu và sơ đồ ghế → nhập phim, thể loại → cấu hình bảng giá, combo bắp nước → lập lịch suất chiếu.

**Kết quả:** Hệ thống có dữ liệu rạp, phòng, ghế, phim, giá và suất chiếu để phục vụ đặt vé.

### Luồng 2 – Đăng ký tài khoản

Customer đăng ký → xác thực email → đăng nhập → xem lịch sử đặt vé.

**Kết quả:** Tài khoản được xác thực và chỉ truy cập được dữ liệu cá nhân theo quyền.

### Luồng 3 – Customer đặt vé

Tìm phim/suất chiếu → chọn suất chiếu → chọn ghế → chọn bắp nước → kiểm tra thông tin → thanh toán giả lập → nhận vé điện tử.

**Kết quả:** Booking được xác nhận, ghế chuyển sang trạng thái đã bán và vé được phát hành.

### Luồng 4 – Guest đặt vé

Tìm phim/suất chiếu → chọn suất chiếu → chọn ghế → chọn bắp nước → nhập thông tin liên hệ → thanh toán giả lập → nhận vé điện tử → tra cứu bằng mã đặt chỗ.

**Kết quả:** Guest đặt và tra cứu được vé mà không cần tài khoản.

### Luồng 5 – Vận hành suất chiếu

Manager tạo suất chiếu → gán phòng chiếu → mở bán (`on_sale`) → khách đặt vé → Staff soát vé → suất chiếu bắt đầu (`started`) → kết thúc (`completed`).

**Kết quả:** Quy trình vận hành suất chiếu thực hiện được theo đúng quyền Manager và Staff.

Các trường hợp lỗi như ghế đã bị giữ, thanh toán thất bại, vé không hợp lệ, truy cập sai quyền và trùng lịch chiếu phải được kiểm thử riêng.

## 5. Chức năng mở rộng

Nhóm chỉ xem xét sau khi các luồng chính và các yêu cầu bắt buộc hoạt động ổn định:

- Cập nhật trạng thái ghế thời gian thực bằng WebSocket.
- Tích hợp cổng thanh toán thật.
- Trợ lý ảo sử dụng LLM.
- Đăng nhập bằng Google.

Việc cập nhật trạng thái ghế theo API thông thường vẫn thuộc nghiệp vụ cốt lõi; WebSocket là phần mở rộng, không phải điều kiện để thay thế cơ chế chống đặt trùng ghế ở server.

## 6. Yêu cầu kỹ thuật

| Thành phần | Yêu cầu theo đề bài |
|---|---|
| Frontend | React 19, Vite, JavaScript ES2023/JSX |
| Routing và dữ liệu | React Router 8 Data Router, TanStack Query 5 |
| State | React Hooks, Context, useReducer và luồng dữ liệu theo Flux |
| UI | HTML5, CSS3, Flexbox, Grid, Tailwind CSS 4, shadcn/ui, Recharts |
| Forms | react-hook-form, Zod |
| Backend | Node.js 22 LTS trở lên, Express.js 5, ES Modules |
| Kiến trúc | React SPA và 3 dịch vụ Express: dịch vụ rạp/lõi, thanh toán, thông báo |
| Cơ sở dữ liệu | PostgreSQL 17, Knex 3 hoặc giải pháp ORM/query builder khác nếu được nhóm thống nhất |
| API | REST JSON, kiểm chứng dữ liệu, tài liệu OpenAPI 3.1, Swagger UI |
| Email, QR | Nodemailer, qrcode, Mailpit phục vụ demo |
| Logging | pino, pino-http |
| Testing | Vitest, Supertest, React Testing Library, Playwright |
| Triển khai | GitHub, Docker, Docker Compose, GitHub Actions, cloud |

**Ràng buộc kỹ thuật:**

- Giao diện chính phải là React SPA render ở client; không thay thế bằng framework full-stack như Next.js.
- Frontend không truy cập PostgreSQL trực tiếp.
- Các dịch vụ giao tiếp qua REST API có tài liệu OpenAPI. Mỗi dịch vụ chỉ đọc, ghi dữ liệu thuộc phạm vi sở hữu của mình.
- Mã nguồn, tên bảng, cột, endpoint và trường JSON dùng tiếng Anh; giao diện người dùng dùng tiếng Việt có dấu.
- Thời gian hiển thị theo `Asia/Ho_Chi_Minh`; tiền tệ theo VND.
- Không đưa mật khẩu, JWT secret, API key, SMTP secret hoặc thông tin nhạy cảm vào Git. Chỉ commit các file `.env.example`; không đặt secret trong biến Vite được gửi xuống trình duyệt.

## 7. Yêu cầu phi chức năng

### 7.1. Bảo mật

- Access token JWT có thời hạn 15 phút, lưu trong bộ nhớ, kiểm tra chữ ký và các trường bắt buộc như `iss`, `aud`, `exp`.
- Refresh token được lưu dạng băm phía server, sử dụng cookie `HttpOnly`, `Secure`, `SameSite=Strict`, giới hạn `Path`, có xoay vòng và phát hiện sử dụng lại.
- Kiểm tra role, quyền sở hữu dữ liệu và phạm vi rạp trên các API cần bảo vệ.
- Sử dụng truy vấn có tham số; kiểm chứng dữ liệu đầu vào bằng Zod; hạn chế XSS, injection và IDOR.
- Cấu hình CORS theo origin cho phép, CSRF phù hợp với các endpoint dùng cookie, rate limiting và giới hạn kích thước request.
- Bảo vệ giao tiếp server-to-server bằng API key, chữ ký HMAC hoặc service token theo yêu cầu đề bài.
- Không trả thông tin nhạy cảm không cần thiết trong response và log.
- Sử dụng HTTPS và các HTTP security headers phù hợp.

### 7.2. Kiểm thử

- Unit test bằng Vitest cho các hàm nghiệp vụ; tối thiểu 8 trường hợp kiểm thử cho mỗi module theo đề gốc (mục 3.2).
- API integration test bằng Vitest, Supertest và cơ sở dữ liệu thử nghiệm.
- Component test bằng React Testing Library cho tối thiểu 2 component.
- End-to-end test bằng Playwright cho các luồng nghiệp vụ chính, chạy trên Docker Compose.
- Kiểm thử các trường hợp thành công và lỗi tương ứng với HTTP 400, 401, 403, 404, 409, 422 khi áp dụng.
- Độ bao phủ mã nguồn phần `services/api` tối thiểu 60%; kết quả thực tế phải được ghi trong báo cáo.
- Có bảng kiểm thử riêng cho JWT, refresh token, RBAC, IDOR, injection, XSS, CORS, CSRF, rate limit và bảo mật server-to-server.

### 7.3. Hiệu năng

- Mục tiêu API danh sách phim: dưới 200 ms.
- Mục tiêu API trạng thái ghế: dưới 100 ms.
- Frontend tách bundle theo route, dung lượng bundle ban đầu tối đa 250 KB gzip.
- Ảnh poster được lazy-load, hạn chế layout shift.
- Mục tiêu Lighthouse Performance trang chủ desktop từ 80 điểm trở lên.
- Chỉ mục được sử dụng cho lọc, sắp xếp và nối bảng; danh sách cần có phân trang để tránh truy vấn N+1.
- Ghi kết quả đo thực tế; không sử dụng số liệu ước tính thay cho kết quả đo.

### 7.4. Giao diện

- Thiết kế mobile-first, kiểm tra ở 360 px, 768 px và 1280 px.
- Các trang quản trị phải sử dụng tốt từ máy tính bảng trở lên.
- Giao diện nhất quán về màu sắc, typography, khoảng cách và các component dùng chung.
- Có trạng thái loading, success, error; biểu mẫu có label và lỗi hiển thị cạnh trường nhập.
- Hỗ trợ thao tác bằng bàn phím, focus state, alt text và độ tương phản theo WCAG AA.
- Có xác nhận trước các thao tác không thể hoàn tác.

### 7.5. Vận hành

- Chạy được toàn hệ thống bằng `docker compose up`, có migration và dữ liệu mẫu.
- Có health check cho các dịch vụ.
- Kiểm tra cấu hình môi trường khi khởi động.
- Log có cấu trúc và request ID để theo dõi giữa các dịch vụ.
- CI thực hiện lint, test và build trước khi merge.
- Có bản triển khai cloud với URL công khai cho SPA và Swagger UI.

## 8. Sản phẩm phải bàn giao

1. Repository có lịch sử commit, Pull Request của các thành viên và hướng dẫn chạy.
2. Ứng dụng chạy được bằng Docker Compose và trên cloud.
3. Cơ sở dữ liệu, migration, seed, tài liệu API OpenAPI/Swagger.
4. Bộ kiểm thử và kết quả bảo mật, độ bao phủ, hiệu năng, responsive.
5. Báo cáo PDF gồm yêu cầu, use case, kiến trúc/SOA, ERD, API, frontend, chức năng, kiểm thử, triển khai và đóng góp thành viên.
6. Video demo tối đa 15 phút, trình bày đủ 5 luồng nghiệp vụ chính trên bản triển khai.

Đóng góp cá nhân được xác minh qua commit, Pull Request và khả năng giải thích phần việc phụ trách.

## 9. Trạng thái lịch sử (đối chiếu ngày 2026-12-09)

Các trạng thái PR bên dưới phản ánh mốc 2026-12-09, không phải trạng thái hiện tại. Xem [register S-07](d13-requirements-traceability.md#hợp-nhất-14--s-07-vòng-8) và evidence theo SHA để đối chiếu mới hơn.

- **Đã hợp nhất trên `main`** (đối chiếu trạng thái PR trên GitHub ngày 2026-12-09, `main` `2a1ae2a`):
  - Tài liệu thiết kế S-02: [`docs/decisions.md`](decisions.md), [`docs/api-contract.md`](api-contract.md), [`docs/openapi.yaml`](openapi.yaml) và [`docs/database.md`](database.md).
  - Các module Auth, Cinema/Rooms/Seats (`A-01`..`A-06`), Movie/Showtime/Pricing/Reports & Layouts (`B-01`..`B-09`), Booking Schema/Cancellation Intents & SeatMap Foundation (`C-01`, `C-02`), Ticket Lookup OTP (`D-06`, PR `#85`), và hạ tầng Docker/CI (`D-01`..`D-04`).
  - **A-07 (PR `#91`):** Quản lý người dùng & live cinema-scoped RBAC nhiều rạp từ `staff_assignments` (`cinemaIds`); `auth.middleware.js` đọc `staff_assignments`.
  - **C-03..C-06 (PR `#95`, `#102`, `#103`, `#104`):** Seat availability, Seat hold, Booking creation và `payment-service:3001` (payment simulator, callback xác nhận booking idempotent).
  - **D-07 (PR `#88`):** Staff Check-in (`POST /api/v1/tickets/check-in`), Eligible Showtimes (`GET /api/v1/check-in/showtimes`), Audience list (`GET /api/v1/showtimes/:id/attendees`), rotatable manual credential và Cancellation Intent Guard.
  - **D-08 (PR `#97`):** Staging implementation và smoke evidence trên Render cho Frontend, Core Express API, PostgreSQL và Swagger UI (chạy preview mode, chờ nghiệm thu tích hợp toàn luồng và tách độc lập Payment/Notification Services).
  - **C-07 (PR `#105`, đã merge 2026-12-06):** Checkout UI (Booking, Checkout, Payment).
  - **C-08 (PR `#129`, đã merge 2026-12-06):** API lịch sử đặt vé (`GET /api/v1/bookings/me`) và quản trị booking.
  - **D-12 Phase 1 (PR `#135`), B-10 (PR `#134`), sửa bộ lọc rạp (PR `#131`), A-12 (PR `#125`), A-14 (PR `#137`), A-15 (PR `#138`):** đã merge 2026-12-06.
  - **Kiểm thử và phiên Role A (đã merge 2026-12-06):** S-03 (PR `#112`), S-05 IDOR (PR `#113`), khôi phục phiên sau tải lại (PR `#124`), A-13 Flow 02 và so khớp OpenAPI (PR `#136`).
  - **D-11 Notification (PR `#141`, `#145`), D-12 Phase 2 (PR `#144`), D-08 SSR Preview (PR `#142`), CI (PR `#146` Compose smoke chạy thủ công, `#149` ghim Actions, `#150` Dependabot, `#152`–`#154` Dependabot bump Actions), sửa test admin (PR `#148`):** đã merge 2026-12-06 đến 2026-12-07.
  - **A-11 giao diện lịch sử đặt vé (PR `#147`):** đã merge 2026-12-09 (`2a1ae2a`).
  - **D-09 (PR `#98`, đã merge vào `main` `ebeccc8`):** Structured logging/redaction, CORS/rate-limiting và quy ước internal HMAC; C-06 callback đã tích hợp HMAC raw-body, timestamp 300 giây, Event ID và PostgreSQL replay receipt. Nghiệm thu tích hợp và cloud vẫn thuộc D-10/D-12.
  - **Sửa hợp đồng Ticket (PR `#126`, đã merge):** xử lý lỗi trùng UUID và chuyển trạng thái không hợp lệ ở module Ticket.
- **Đang là PR mở, chờ cross-review & tích hợp vào `main`:**
  - **D-10 (PR `#99`):** E2E testing.
  - **Các PR mở khác (không thuộc danh sách gốc):** A-09/Flow 02 (PR `#132`, `#133`), C-10 hủy đặt vé (PR `#143`), D-08/D-11/D-12 tiếp theo (PR `#151`, `#155`, `#156`).
- **Chưa hoàn tất / Chờ nghiệm thu cuối:**
  - Hợp nhất các PR còn mở (`D-10`, `D-12` Phase 3, `D-11`, `C-10`) và nghiệm thu E2E toàn luồng (`D-10` / PR `#99`) trên Docker Compose & cloud staging.
  - Giao diện lịch sử đặt vé của Customer (A-11, PR `#147`) đã có trên `main`; chưa chạy trên trình duyệt với API thật.

## 10. Nội dung đã chốt & các mục còn chờ xác nhận

- **Đã chốt tại mốc S-02 (`docs/decisions.md`):**
  - Ranh giới 3 dịch vụ Express (`core-service`, `payment-service`, `notification-service`) và quyền sở hữu dữ liệu.
  - Hợp đồng API chung, định dạng JSON thành công/lỗi, phân trang, lọc và OpenAPI 3.1.
  - Cơ chế access token JWT 15 phút, refresh session cookie `HttpOnly` 7 ngày có rotation và phát hiện reuse; hướng live cinema-scoped RBAC nhiều rạp theo `staff_assignments` (đã thống nhất giữa Role A/B/D, tích hợp tại `A-07`/`D-07`).
  - Thời gian giữ ghế 10 phút, khóa nguyên tử DB, ghép cặp ghế đôi và chính sách hủy vé/hoàn tiền trước $\ge 120$ phút.
  - Hợp đồng chuyển trạng thái thanh toán, phát hành vé và gửi thông báo nội bộ (`/internal/v1/*`).
- **Tình trạng S-01 (`docs/roles.md`, Issue `#43`, PR `#106`):**
  - `docs/roles.md` đã ghi nhận thông tin 4 thành viên và chuyển sang khung kế hoạch **28 ngày**; cả 4 thành viên (`@trnt-pyu`, `@ntnghia1612`, `@thandan1241`, `@ciroz217`) đã comment xác nhận phạm vi, khung 28 ngày và Definition of Done tại `#43` (theo dõi hoàn tất qua PR `#106`, thay thế `#100` đã đóng).
  - Việc kiểm chứng nội dung, quyền truy cập hiện tại của 13 tabs Google Docs dùng chung và đồng bộ Target Date / Estimate trên GitHub Project vẫn cần hoàn tất trước khi đóng `#43`.
