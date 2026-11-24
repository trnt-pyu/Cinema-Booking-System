# API Contract – Đặc Tả Giao Tiếp Hệ Thống (S-02)

Tài liệu đặc tả toàn bộ giao diện lập trình ứng dụng (API) của hệ thống **Cinema Ticket Booking System** theo kiến trúc 3 dịch vụ Express (Core, Payment, Notification) được thống nhất tại mốc S-02.

- **Base URL Public:** `/api/v1` (Frontend gọi qua Reverse Proxy / Vite Dev Proxy).
- **Base URL Internal:** `/internal/v1` (Giao tiếp liên dịch vụ nội bộ, bảo mật bằng header `X-Internal-Api-Key`).
- **Múi giờ chuẩn:** `Asia/Ho_Chi_Minh` (định dạng ISO-8601, e.g. `2026-11-15T19:30:00+07:00`).
- **Đơn vị tiền tệ:** `VND` (số nguyên, e.g. `95000`).
- **Định dạng định danh:** `UUIDv4`.

---

## 1. Quy Ước Chung & Định Dạng Trao Đổi

### 1.1. Cấu Trúc JSON Phản Hồi Thành Công (Success Response)

#### a) Đối tượng đơn lẻ (Single Object):

```json
{
  "data": {
    "id": "c1f7b9e2-4d5a-4e89-a1b2-c3d4e5f6a7b8",
    "title": "Mai",
    "durationMinutes": 131,
    "status": "now_showing"
  }
}
```

#### b) Danh sách có phân trang (Paginated List):

Áp dụng cho các API lấy danh sách nhiều bản ghi (`movies`, `showtimes`, `bookings`, `users`...).

```json
{
  "data": [
    { "id": "uuid-1", "title": "Phim A" },
    { "id": "uuid-2", "title": "Phim B" }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 45,
    "totalPages": 5
  }
}
```

### 1.2. Cấu Trúc JSON Báo Lỗi (Error Response)

Mọi phản hồi lỗi (HTTP status code $\ge 400$) đều phải tuân thủ schema:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu gửi lên không hợp lệ.",
    "details": [
      {
        "field": "email",
        "message": "Email không đúng định dạng."
      }
    ]
  }
}
```

### 1.3. Bảng Mã Lỗi HTTP & Error Code Chuẩn

| HTTP Status         | Error Code                    | Ý nghĩa / Ngữ cảnh phát sinh                                                       |
| ------------------- | ----------------------------- | ---------------------------------------------------------------------------------- |
| `400 Bad Request`   | `VALIDATION_ERROR`            | Dữ liệu đầu vào sai định dạng (Zod validate thất bại).                             |
| `401 Unauthorized`  | `UNAUTHORIZED`                | Thiếu hoặc JWT token hết hạn / không hợp lệ.                                       |
| `403 Forbidden`     | `EMAIL_NOT_VERIFIED`          | Tài khoản phải xác thực email trước khi đăng nhập.                                 |
| `403 Forbidden`     | `FORBIDDEN_CINEMA_SCOPE`      | Staff/Manager cố gắng thao tác trên dữ liệu rạp khác ngoài phạm vi được phân công. |
| `403 Forbidden`     | `FORBIDDEN_ROLE`              | Vai trò người dùng không có quyền truy cập endpoint này.                           |
| `404 Not Found`     | `RESOURCE_NOT_FOUND`          | Tài nguyên không tồn tại (`MOVIE_NOT_FOUND`, `SHOWTIME_NOT_FOUND`, etc.).          |
| `409 Conflict`      | `SEAT_ALREADY_HELD`           | Ghế đã có người khác giữ chỗ trong vòng 10 phút hoặc đã bán.                       |
| `409 Conflict`      | `SHOWTIME_OVERLAP`            | Suất chiếu mới bị trùng thời gian với suất chiếu khác trong cùng phòng.            |
| `409 Conflict`      | `ROOM_CHANGE_NOT_ALLOWED`     | Không thể đổi phòng chiếu khi suất chiếu không còn ở trạng thái `draft` hoặc đã có ghế giữ/đặt. |
| `409 Conflict`      | `TICKET_ALREADY_CHECKED_IN`   | Vé đã được quét QR check-in trước đó.                                              |
| `409 Conflict`      | `IDEMPOTENCY_CONFLICT`        | Header `Idempotency-Key` gửi lên với payload khác so với yêu cầu trước đó.         |
| `409 Conflict`      | `RESOURCE_IN_USE`             | Không thể xóa/sửa tài nguyên đang được tham chiếu (rạp còn phòng, phòng còn lịch chiếu, ghế đã dùng). |
| `422 Unprocessable` | `CANCELLATION_WINDOW_EXPIRED` | Khách yêu cầu hủy vé nhưng cách giờ chiếu ít hơn 120 phút.                         |
| `422 Unprocessable` | `INVALID_STATUS_TRANSITION`   | Chuyển trạng thái suất chiếu không đúng luồng (`draft → on_sale → started → completed`) hoặc sửa suất đã chiếu. |
| `500 Server Error`  | `INTERNAL_SERVER_ERROR`       | Lỗi ngoại lệ chưa được xử lý tại backend.                                          |
| `503 Unavailable`   | `AUTH_NOT_CONFIGURED`         | Dịch vụ xác thực chưa được cấu hình `AUTH_JWT_SECRET` phía máy chủ.                |

### 1.4. Cơ Chế Xác Thực & Phân Quyền

1. **Khách hàng & Quản trị viên (Client $\rightarrow$ Server):**
   - Header: `Authorization: Bearer <ACCESS_TOKEN>`
   - Access Token có thời hạn **15 phút**, Refresh Token có thời hạn **7 ngày** (kèm cơ chế rotation).
2. **Giao tiếp nội bộ (Service $\rightarrow$ Service):**
   - Header: `X-Internal-Api-Key: <INTERNAL_API_SECRET>`
   - Chỉ cho phép các dịch vụ Express nội bộ trong cụm Docker trao đổi với nhau.

---

## 2. Danh Mục Public APIs (`/api/v1/*`)

### 2.1. Role A – Authentication, Users, Cinemas & Rooms (`core-service:3000`)

| Method   | Endpoint                          | Quyền hạn              | Mô tả                                                         |
| -------- | --------------------------------- | ---------------------- | ------------------------------------------------------------- |
| `POST`   | `/api/v1/auth/register`           | Public                 | Đăng ký tài khoản Customer                                    |
| `POST`   | `/api/v1/auth/verify-email`       | Public                 | Xác thực email bằng mã OTP / Token                            |
| `POST`   | `/api/v1/auth/login`              | Public                 | Đăng nhập lấy cặp Access & Refresh Token                      |
| `POST`   | `/api/v1/auth/refresh`            | Public                 | Đổi Refresh Token lấy Access Token mới                        |
| `POST`   | `/api/v1/auth/logout`             | Public (Refresh Token) | Đăng xuất và thu hồi Refresh Token trong DB                   |
| `GET`    | `/api/v1/users/me`                | Authenticated          | Lấy thông tin tài khoản đang đăng nhập                        |
| `PATCH`  | `/api/v1/users/me`                | Authenticated          | Cập nhật hồ sơ cá nhân (tên, số điện thoại)                   |
| `GET`    | `/api/v1/admin/users`             | Admin                  | Quản lý danh sách người dùng (Customer, Staff, Manager)       |
| `POST`   | `/api/v1/admin/users`             | Admin                  | Tạo tài khoản Staff/Manager và gắn `cinemaId` quản lý         |
| `PATCH`  | `/api/v1/admin/users/:id`         | Admin                  | Cập nhật vai trò hoặc chuyển đổi cụm rạp công tác             |
| `GET`    | `/api/v1/cinemas`                 | Public                 | Lấy danh sách cụm rạp (phân trang `page`, `limit`, tìm kiếm `q`) |
| `POST`   | `/api/v1/cinemas`                 | Admin                  | Thêm mới cụm rạp                                              |
| `GET`    | `/api/v1/cinemas/:id`             | Public                 | Chi tiết cụm rạp                                              |
| `PATCH`  | `/api/v1/cinemas/:id`             | Admin                  | Chỉnh sửa thông tin rạp                                       |
| `DELETE` | `/api/v1/cinemas/:id`             | Admin                  | Xóa cụm rạp (chặn khi còn phòng chiếu)                        |
| `GET`    | `/api/v1/cinemas/:cinemaId/rooms` | Public                 | Lấy danh sách phòng chiếu theo cụm rạp                        |
| `GET`    | `/api/v1/rooms?cinemaId=...`       | Public                 | Alias tương thích cho danh sách phòng theo cụm rạp             |
| `POST`   | `/api/v1/cinemas/:cinemaId/rooms` | Admin                  | Tạo mới phòng chiếu                                           |
| `PATCH`  | `/api/v1/rooms/:id`               | Admin                  | Chỉnh sửa tên phòng chiếu                                     |
| `DELETE` | `/api/v1/rooms/:id`               | Admin                  | Xóa phòng chiếu (chặn khi đã có lịch chiếu)                   |
| `GET`    | `/api/v1/rooms/:roomId/seats`     | Public                 | Lấy sơ đồ cấu hình ghế của phòng                              |
| `PUT`/`POST` | `/api/v1/rooms/:roomId/seats` | Admin                  | Thay thế ma trận ghế (`standard`, `vip`, `couple`); chặn khi phòng đã có lịch chiếu |

Ghế `couple` phải có `id` và `couplePairId` là UUID của ghế đôi đối ứng trong cùng payload; hai ghế phải liên kết hai chiều. Ghế thường/VIP không có `couplePairId`. Các ghế cũ chưa được ghép cần cấu hình lại trước khi hỗ trợ đặt ghế đôi.

#### Auth request/response examples

`POST /api/v1/auth/register`

```json
// request
{ "email": "customer@example.com", "password": "P@ssw0rd123" }
// 201 response
{
  "data": {
    "userId": "c1f7b9e2-4d5a-4e89-a1b2-c3d4e5f6a7b8",
    "email": "customer@example.com",
    "emailVerified": false
  }
}
// 503 response — chưa cấu hình dịch vụ gửi email xác thực
{
  "error": {
    "code": "NOTIFICATION_UNAVAILABLE",
    "message": "Verification email could not be sent",
    "details": null
  }
}
```

`POST /api/v1/auth/verify-email`

```json
// request
{ "email": "customer@example.com", "code": "849201" }
// 200 response
{ "data": { "email": "customer@example.com", "emailVerified": true } }
```

`POST /api/v1/auth/login`

```json
// request
{ "email": "customer@example.com", "password": "P@ssw0rd123" }
// 200 response
{
  "data": {
    "accessToken": "<JWT>",
    "refreshToken": "<opaque-token>",
    "expiresIn": 900
  }
}
// 403 response — email chưa được xác thực
{
  "error": {
    "code": "EMAIL_NOT_VERIFIED",
    "message": "Email verification is required",
    "details": null
  }
}
```

`POST /api/v1/auth/refresh`

```json
// request
{ "refreshToken": "<opaque-token>" }
// 200 response
{
  "data": {
    "accessToken": "<NEW_JWT>",
    "refreshToken": "<NEW_OPAQUE_TOKEN>",
    "expiresIn": 900
  }
}
// 401 response — token hết hạn, đã bị thu hồi hoặc không hợp lệ
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Refresh token không hợp lệ hoặc đã hết hạn.",
    "details": null
  }
}
```

`POST /api/v1/auth/logout`

Logout không yêu cầu Bearer Access Token: request được xác thực bằng chính `refreshToken` trong body (tương tự token revocation endpoint), nên endpoint được khai báo là public kèm Refresh Token.

```json
// request
{ "refreshToken": "<opaque-token>" }
// 200 response
{ "data": { "loggedOut": true } }
// 401 response — refresh token không hợp lệ
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Invalid credentials or refresh token",
    "details": null
  }
}
```

---

### 2.2. Role B – Movies, Showtimes, Prices & Reports (`core-service:3000`)

| Method   | Endpoint                       | Quyền hạn     | Mô tả                                                                                                            |
| -------- | ------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/movies`               | Public        | Lấy danh sách phim (phân trang, lọc theo `status`, `genre`, `format`, `cinemaId`, `date`)                        |
| `GET`    | `/api/v1/movies/search`        | Public        | Tìm kiếm phim theo từ khóa `q` và gợi ý autocomplete (`limit`)                                                   |
| `GET`    | `/api/v1/movies/:id`           | Public        | Lấy chi tiết phim, diễn viên, đạo diễn, trailer và suất chiếu liên quan                                          |
| `POST`   | `/api/v1/movies`               | Admin         | Thêm phim mới vào danh mục                                                                                       |
| `PATCH`  | `/api/v1/movies/:id`           | Admin         | Cập nhật thông tin hoặc trạng thái phim (`now_showing`, `coming_soon`, `ended`)                                  |
| `DELETE` | `/api/v1/movies/:id`           | Admin         | Xóa hoặc ẩn phim                                                                                                 |
| `GET`    | `/api/v1/showtimes`            | Public        | Lấy danh sách suất chiếu (lọc theo `cinemaId`, `movieId`, `date`, `status`)                                      |
| `GET`    | `/api/v1/showtimes/:id`        | Public        | Chi tiết suất chiếu kèm bảng giá theo loại ghế                                                                   |
| `POST`   | `/api/v1/showtimes`            | Admin/Manager | Tạo suất chiếu mới kèm bảng giá (kiểm tra chống trùng phòng $\ge 15$ phút dọn phòng)                             |
| `PATCH`  | `/api/v1/showtimes/:id`        | Admin/Manager | Chỉnh sửa giờ chiếu, phòng chiếu                                                                                 |
| `PATCH`  | `/api/v1/showtimes/:id/status` | Admin/Manager | Chuyển trạng thái suất chiếu (`draft` $\rightarrow$ `on_sale` $\rightarrow$ `started` $\rightarrow$ `completed`) |
| `GET`    | `/api/v1/prices`               | Public        | Xem bảng giá vé cơ sở theo suất chiếu                                                                            |
| `POST`   | `/api/v1/prices`               | Admin/Manager | Thiết lập giá theo loại ghế (`standard`, `vip`, `couple`)                                                        |
| `PATCH`  | `/api/v1/prices/:id`           | Admin/Manager | Điều chỉnh mức giá vé                                                                                            |
| `GET`    | `/api/v1/reports/revenue`      | Admin/Manager | Báo cáo doanh thu (theo rạp, phim, khoảng thời gian; Manager bị giới hạn theo `cinemaId`)                        |
| `GET`    | `/api/v1/reports/occupancy`    | Admin/Manager | Báo cáo tỷ lệ lấp đầy ghế theo suất chiếu và theo rạp                                                            |

---

### 2.3. Role C – Bookings, Seat Hold, Products & Payment Simulator

#### a) Thực thi tại `core-service:3000` (Quản lý Đặt chỗ & Giữ ghế):

| Method | Endpoint                          | Quyền hạn      | Mô tả                                                                                                                                           |
| ------ | --------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/showtimes/:id/seats`     | Public         | Lấy sơ đồ ghế suất chiếu và trạng thái thời gian thực (`available`, `held`, `sold`)                                                           |
| `GET`  | `/api/v1/products`                | Public         | Lấy danh mục bắp nước, combo đính kèm đơn đặt vé                                                                                                |
| `POST` | `/api/v1/bookings`                | Public/Auth    | Tạo đơn đặt vé Customer hoặc Guest; Guest nhận checkout token ngắn hạn, khóa ghế nguyên tử **10 phút**                                          |
| `GET`  | `/api/v1/bookings/me`             | Customer       | Lấy lịch sử các đơn đặt vé của người dùng đăng nhập                                                                                             |
| `GET`  | `/api/v1/bookings/:referenceCode` | Public/Auth    | Tra cứu chi tiết đơn đặt chỗ qua mã tham chiếu                                                                                                  |
| `POST` | `/api/v1/bookings/:id/cancel`     | Customer/Guest | Hủy vé: kiểm tra trước giờ chiếu $\ge 120$ phút; hỗ trợ Guest xác minh qua body `{ "referenceCode", "email" }`; gọi hoàn tiền và giải phóng ghế |

#### b) Thực thi tại `payment-service:3001` (Cổng Thanh Toán Giả Lập):

| Method | Endpoint                      | Quyền hạn   | Mô tả                                                                                                          |
| ------ | ----------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/payments/process`    | Customer/Guest | Customer phải sở hữu booking theo JWT; Guest dùng `X-Guest-Checkout-Token` nhận khi tạo booking. **Bắt buộc:** `Idempotency-Key`. |
| `GET`  | `/api/v1/payments/:bookingId` | Customer       | Yêu cầu JWT và xác minh booking thuộc người dùng; Guest xem kết quả từ response thanh toán và tra cứu vé qua D-06 OTP. |

---

### 2.4. Role D – Tickets, QR Code, Staff Check-in & System (`core-service:3000`)

| Method | Endpoint                          | Quyền hạn     | Mô tả                                                                                                                        |
| ------ | --------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/tickets/lookup`          | Public        | Tra cứu vé điện tử cho Guest/Customer qua referenceCode, email, giới hạn dữ liệu, rate limit                                 |
| `POST` | `/api/v1/tickets/check-in`        | Staff/Manager | Soát vé qua quét mã QR tại cổng rạp. Ràng buộc theo `cinemaId` và chống check-in lặp. JWT, role cinema scope, mã QR, lỗi 409 |
| `GET`  | `/api/v1/showtimes/:id/attendees` | Staff/Manager | Danh sách khán giả đã đặt vé và tình trạng check-in theo suất chiếu. Staff/Manager, phân trang, giới hạn theo rạp            |
| `GET` | `/api/v1/check-in/showtimes` | Staff/Manager | Danh sách suất chiếu thuộc rạp được phân công, phân trang |
| `GET`  | `/api/v1/health`                  | Public        | Kiểm tra liveness trạng thái hoạt động của dịch vụ Express                                                                   |
| `GET`  | `/api/v1/ready`                   | Public        | Kiểm tra kết nối cơ sở dữ liệu PostgreSQL                                                                                    |

---

## 3. Danh Mục Internal APIs (`/internal/v1/*`)

Các endpoint nội bộ chỉ phục vụ giao tiếp server-to-server. **Bắt buộc** header: `X-Internal-Api-Key: <SECRET>`.

### 3.1. `PATCH /internal/v1/bookings/:id/payment-result`

- **Bên gọi:** `payment-service` $\rightarrow$ **Bên nhận:** `core-service`
- **Mục đích:** Báo cáo kết quả thanh toán để Core Service cập nhật trạng thái đơn vé và phát hành vé. Thanh toán hợp lệ trước khi phát hành Ticket
- **Request Body:**
  ```json
  {
    "paymentId": "5f1a2b3c-4d5e-6f7a-8b9c-0d1e2f3a4b5c",
    "providerReference": "SIM_PAY_987654321",
    "status": "succeeded", // "succeeded" | "failed"
    "amountVnd": 255000,
    "paidAt": "2026-11-15T19:35:10+07:00"
  }
  ```
- **Xử lý:**
  - Trong transaction, khóa Booking rồi khóa tất cả `showtime_seats`; chỉ tiếp tục nếu Booking còn `pending` và mọi ghế đều `held`, `held_by_booking_id` trỏ đến Booking này, `hold_expires_at > NOW()`.
  - Nếu `status = "succeeded"`: Payment Service lưu thời điểm xác nhận giao dịch vào `payments.paid_at`; Core Service nhận thời điểm này qua `paidAt`, đổi Booking sang `confirmed`, cập nhật `showtime_seats` thành `sold`, tạo bản ghi `tickets` và sinh mã QR.
  - Nếu `status = "failed"`: Đổi Booking sang `cancelled` và mở khóa ghế về `available`.
- **Response:** `200 OK` `{ "bookingId": "...", "status": "confirmed", "ticketsIssued": 2 }` khi thành công; khi thất bại, `status` là `cancelled` và `ticketsIssued` là `0`.
- Trường `paidAt` trong kết quả thanh toán lấy từ `payments.paid_at`, do Payment Service ghi nhận khi xác nhận giao dịch thành công; với thanh toán đang chờ hoặc thất bại, giá trị là `null`. Core Service không ghi trực tiếp vào bảng `payments`.
- Nếu callback `succeeded` đến sau khi hết hạn giữ ghế hoặc ghế không còn ở trạng thái `held` với `held_by_booking_id` bằng booking này, Core Service không xác nhận booking và không phát hành vé; trả `409 BOOKING_HOLD_EXPIRED` hoặc `409 SEAT_HOLD_LOST`. Payment Service phải hoàn tiền toàn bộ với khóa idempotency ổn định `refund:<paymentId>`. Nếu nhà cung cấp hoàn tiền lỗi, giữ payment ở `succeeded`, retry callback/hoàn tiền qua tiến trình reconciliation; chỉ chuyển sang `refunded` và ghi `refunded_at` sau khi hoàn tiền được xác nhận.

### 3.2. `POST /internal/v1/payments/refund`

- **Bên gọi:** `core-service` $\rightarrow$ **Bên nhận:** `payment-service`
- **Mục đích:** Yêu cầu hoàn tiền khi khách hủy vé hợp lệ trước giờ chiếu $\ge 120$ phút.
- **Request Body:**
  ```json
  {
    "bookingId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    "amountVnd": 255000,
    "reason": "Customer cancellation before 120 minutes"
  }
  ```
- **Response:** `200 OK` `{ "refundId": "uuid", "status": "refunded", "refundedAt": "..." }`

### 3.3. `POST /internal/v1/notifications/send-verification`

- **Bên gọi:** `core-service` $\rightarrow$ **Bên nhận:** `notification-service`
- **Mục đích:** Gửi email chứa mã OTP hoặc link kích hoạt khi người dùng đăng ký tài khoản.
- **Request Body:**
  ```json
  {
    "email": "customer@example.com",
    "fullName": "Nguyễn Văn A",
    "verificationCode": "849201",
    "expiresAt": "2026-11-15T20:00:00+07:00"
  }
  ```
- **Response:** `202 Accepted`

### 3.4. `POST /internal/v1/notifications/send-ticket`

- **Bên gọi:** `core-service` $\rightarrow$ **Bên nhận:** `notification-service`
- **Mục đích:** Gửi email xác nhận đặt vé thành công kèm mã QR vé điện tử.
- **Request Body:**
  ```json
  {
    "email": "customer@example.com",
    "referenceCode": "BK-20261115-8891",
    "movieTitle": "Mai",
    "cinemaName": "Cinema Center Quận 1",
    "roomName": "Phòng Chiếu 1",
    "startsAt": "2026-11-15T20:00:00+07:00",
    "seats": ["A1", "A2"],
    "totalAmountVnd": 255000,
    "tickets": [
      {
        "ticketId": "ticket-uuid-1",
        "seatLabel": "A1",
        "qrCodePayload": "TICKET:uuid-1:HMAC_SIGNATURE"
      }
    ]
  }
  ```
- **Response:** `202 Accepted`

### 3.5. `POST /internal/v1/notifications/send-cancellation`

- **Bên gọi:** `core-service` $\rightarrow$ **Bên nhận:** `notification-service`
- **Mục đích:** Gửi email thông báo hủy vé và xác nhận hoàn tiền cho khách hàng.
- **Request Body:**
  ```json
  {
    "email": "customer@example.com",
    "referenceCode": "BK-20261115-8891",
    "movieTitle": "Mai",
    "refundAmountVnd": 255000,
    "cancelledAt": "2026-11-15T17:00:00+07:00"
  }
  ```
- **Response:** `202 Accepted`

---

## 4. Chi Tiết Một Số Payload Nghiệp Vụ Trọng Tâm

### 4.1. Tạo Booking Khóa Ghế (`POST /api/v1/bookings`)

- **Request Body:**
  ```json
  {
    "showtimeId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    "seatIds": ["seat-uuid-1", "seat-uuid-2"],
    "combos": [{ "productId": "product-uuid-popcorn", "quantity": 1 }],
    "guestInfo": {
      "fullName": "Nguyễn Thị Khách",
      "email": "guest@example.com",
      "phone": "0901234567"
    }
  }
  ```
- **Quy tắc xử lý:**
  - Nếu `seatIds` chứa 1 ghế thuộc cặp ghế đôi (`couple`) mà không có ghế còn lại $\rightarrow$ Lỗi `400 VALIDATION_ERROR` (_"Ghế đôi phải được đặt theo cặp"_).
  - Khóa hàng trong DB transaction (`FOR UPDATE`), kiểm tra trạng thái trong bảng `showtime_seats`. Nếu có ghế đang bị giữ hoặc đã bán $\rightarrow$ Lỗi `409 SEAT_ALREADY_HELD`.
- **Response `201 Created`:**
  ```json
  {
    "data": {
      "bookingId": "8f12a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
      "referenceCode": "BK-20261115-8891",
      "status": "pending",
      "totalAmountVnd": 255000,
      "holdExpiresAt": "2026-11-15T19:40:00+07:00",
      "holdRemainingSeconds": 600,
      "guestCheckoutToken": "signed-booking-scoped-token"
    }
  }
  ```

- **Seat hold:** `available -> held`, với `heldByBookingId` và `holdExpiresAt = now + 10 minutes`.
- **Guest checkout token:** Với booking Guest, Core trả `guestCheckoutToken` dùng riêng cho `payment:process`, gắn với `bookingId` và hết hạn tại `holdExpiresAt`. Token HMAC-SHA256 chứa `bookingId`, scope và hạn dùng (không chứa PII), được ký bằng `BOOKING_ACCESS_TOKEN_SECRET` cấu hình giống nhau ở Core/Payment; không ghi token vào log, URL hoặc localStorage. Customer không nhận token này và phải dùng JWT.
- **Ghế đôi:** Khi payload chọn một ghế `seatType = couple`, client phải gửi cả hai ghế trong cặp thông qua `couplePairId`; server đối chiếu trong transaction và từ chối nếu thiếu.
- **Giá:** Tổng tiền dùng `prices.amountVnd` theo `seatType` của suất chiếu cộng `booking_items.unitPriceVnd * quantity`; client không gửi số tiền.
- **Guest:** `guestInfo.fullName`, `guestInfo.email`, `guestInfo.phone` tương ứng với `guest_full_name`, `guest_email`, `guest_phone`.
- **Truy cập chi tiết:** `GET /api/v1/bookings/:referenceCode` yêu cầu JWT Customer; server chỉ trả dữ liệu khi `bookings.user_id` bằng `userId` trong JWT. Guest dùng luồng OTP D-06, không truy cập API này và không nhận PII qua mã tham chiếu.
- **Trạng thái Booking:** `pending | confirmed | cancelled | expired`.
- **Trạng thái Seat:** `available | held | sold`.
- **Lỗi:** `400 VALIDATION_ERROR`, `409 SEAT_ALREADY_HELD`, `404 SHOWTIME_NOT_FOUND`.

### 4.2. Thanh Toán Giả Lập (`POST /api/v1/payments/process`)

- **Headers:**
  - `Idempotency-Key: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d`
  - Customer: `Authorization: Bearer <JWT>`; Payment Service xác minh người dùng sở hữu `bookingId`.
  - Guest: `X-Guest-Checkout-Token: <guestCheckoutToken>`; token phải đúng booking, scope `payment:process`, chưa hết hạn và booking vẫn trong thời gian giữ ghế.
- **Request Body:**
  ```json
  {
    "bookingId": "8f12a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "paymentMethod": "simulator_card",
    "simulateOutcome": "succeeded" // hoặc "failed" để kiểm thử lỗi
  }
  ```
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "paymentId": "5f1a2b3c-4d5e-6f7a-8b9c-0d1e2f3a4b5c",
      "bookingId": "8f12a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
      "amountVnd": 255000,
      "status": "succeeded",
      "providerReference": "SIM_PAY_987654321",
      "paidAt": "2026-11-15T19:35:10+07:00"
    }
  }
  ```

- **Trạng thái thanh toán:** `pending -> succeeded | failed`; `succeeded -> refunded` khi hủy vé. Không cho phép chuyển tiếp lần nữa khỏi các trạng thái kết thúc này.
- **Tính lũy nghiệm:** Header `Idempotency-Key` là bắt buộc và có giá trị duy nhất. Gửi lại cùng key và cùng `bookingId`, `paymentMethod`, `simulateOutcome` sẽ nhận kết quả ban đầu; nếu payload khác, trả `409 IDEMPOTENCY_CONFLICT`.
- **Quyền thanh toán:** Customer phải gửi JWT hợp lệ và là chủ booking. Guest phải gửi `X-Guest-Checkout-Token` nhận từ `POST /bookings`; token chứa `bookingId`, scope `payment:process`, thời hạn đến `holdExpiresAt`, được ký HMAC-SHA256 bởi secret dùng chung Core/Payment.
- Guest có thể gửi lại cùng request với cùng `Idempotency-Key` để nhận lại kết quả ban đầu khi mạng lỗi; token phải còn hạn và đúng booking. `GET /payments/:bookingId` không cho truy cập công khai.
- **Bàn giao xác nhận:** Khi thanh toán `succeeded`, Payment Service gọi Core Service qua `PATCH /internal/v1/bookings/:id/payment-result`. Core Service xác minh booking và số tiền, chuyển booking `pending -> confirmed`, chuyển toàn bộ ghế đang giữ `held -> sold`, rồi gọi `issueTicketsForConfirmedBooking(trx, bookingId)` trong cùng transaction. Khi retry, trả lại các vé đã có, không phát hành trùng.

### 4.3. Hủy Vé (`POST /api/v1/bookings/:id/cancel`)

- **Customer:** Bearer JWT; server phải xác minh `bookings.user_id` khớp `userId` trong token.
- **Guest:** Gửi yêu cầu OTP qua `POST /api/v1/tickets/lookup/request` với `referenceCode` và email đã lưu cho booking, nhận `lookupId`, rồi gửi `{ "lookupId", "code" }` vào body hủy. Không dùng riêng referenceCode/email làm bằng chứng sở hữu. Endpoint xác minh OTP và booking phải cùng khớp, chưa dùng, chưa hết hạn; challenge được tiêu thụ cùng giao dịch hủy.
- Không gọi `/tickets/lookup/verify` trước khi hủy: endpoint verify tiêu thụ OTP và không thể dùng lại challenge đó để hủy.
- **Guest request body:**
  ```json
  { "lookupId": "uuid-from-otp-request", "code": "123456" }
  ```
- **Điều kiện:** Booking đang `confirmed`, vé chưa check-in, và suất chiếu còn ít nhất 120 phút.
- **Quy trình atomic:** gọi refund, cập nhật Payment `refunded`, Booking `cancelled`, Ticket `cancelled`, và Seat `sold -> available`.
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "bookingId": "8f12a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
      "status": "cancelled",
      "paymentStatus": "refunded",
      "refundedAt": "2026-11-15T19:40:00+07:00"
    }
  }
  ```
- **Lỗi:** `403 FORBIDDEN`, `404 BOOKING_NOT_FOUND`, `409 ALREADY_CANCELLED` hoặc `TICKET_ALREADY_CHECKED_IN`, `422 CANCELLATION_TOO_CLOSE`.

### 4.4. Quét QR Soát Vé (`POST /api/v1/tickets/check-in`)


- **Header:** `Authorization: Bearer <ACCESS_TOKEN>`; Staff/Manager only.
- **Request:** exactly one of `{"qrCode":"ctk_v1_..."}` or `{"ticketCode":"<ticket UUID>"}`. Optional `cinemaId` must match actual ticket cinema and cannot authorize access.
- **Authorization:** verify JWT, current user role/email verification, and live `staff_assignments`; a non-null JWT cinema claim further limits scope. Never trust client role, staff ID or cinema ID.
- **Atomic processing:** lock Booking then Ticket; revalidate QR hash after lock; confirmed Booking + valid Ticket only; lock the Showtime row for shared read and allow only `on_sale`, `started`, `completed`. Update `valid -> used`, set `checked_in_at`, insert successful `ticket_checkins` audit with authenticated staff ID in same transaction. Cancellation (Role C) must follow same lock order and reject used tickets.
- **200 response:** `{ "data": { "ticketId": "<uuid>", "status": "used", "showtimeId": "<uuid>", "cinemaId": "<uuid>", "seatLabel": "A1", "movieTitle": "Mai", "roomName": "Room 1", "startsAt": "<ISO timestamp>", "checkedInAt": "<ISO timestamp>", "staffEmail": "staff@example.test" } }`.
- **Errors:** 400 `VALIDATION_ERROR`; 401 `UNAUTHORIZED`; 403 `FORBIDDEN_ROLE` / `FORBIDDEN_CINEMA_SCOPE`; 404 `TICKET_NOT_FOUND`; 409 `TICKET_ALREADY_CHECKED_IN` / `TICKET_NOT_VALID` / `SHOWTIME_NOT_ELIGIBLE`; 503 if Auth/database unavailable. No state changes for rejected requests. No raw QR/token in logs or response.
- **Audience:** `GET /api/v1/showtimes/:id/attendees?page=1&limit=20` returns `{ data: [{seatLabel, status, checkedInAt}], pagination: {page, limit, total, totalPages} }`. Authorize the showtime's cinema first. Do not return customer PII, booking code, ticket code or QR.
- **Showtime selector:** `GET /api/v1/check-in/showtimes?page=1&limit=20` returns `{ data: [{id, cinemaName, roomName, movieTitle, startsAt, status}], pagination }`, scoped to current assignments and statuses `on_sale | started | completed`. Draft/cancelled showtimes cannot be checked in. Direct audience lookup remains cinema-scoped for historical reporting; listing does not grant check-in permission. Limit 1–100 on both list APIs. All D-07 responses use `Cache-Control: no-store`.
- Further integration and QA: [D-07 documentation](d07-staff-checkin.md).

