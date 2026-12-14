# API Contract – Đặc Tả Giao Tiếp Hệ Thống (S-02)

> **S08 · #177** PATCH /api/v1/users/me dùng Bearer, chỉ nhận fullName và phone. GET /api/v1/products trả thêm description. GET /api/v1/showtimes/{id}/seats giữ mảng data và bổ sung screening cho suất có ghế, bao gồm id, title, posterUrl, cinemaName, roomName và startsAt. Danh sách booking cá nhân trả movieId và posterUrl trong showtime. Xem [OpenAPI](openapi.yaml) và manifest runtime cùng commit để biết kiểu dữ liệu chính xác.

Tài liệu đặc tả toàn bộ giao diện lập trình ứng dụng (API) của hệ thống **Cinema Ticket Booking System** theo kiến trúc 3 dịch vụ Express (Core, Payment, Notification) được thống nhất tại mốc S-02.

- **Base URL Public:** `/api/v1` (Frontend gọi qua Reverse Proxy / Vite Dev Proxy).
- **Base URL Internal:** `/internal/v1` (Giao tiếp liên dịch vụ nội bộ; các endpoint Core/Payment và Notification đã triển khai yêu cầu `X-Internal-Api-Key` và `X-Internal-Service-Token` theo D-12/D-11; xem §1.4 và §3).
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

Mọi phản hồi lỗi (HTTP status code $\ge 400$) đều phải tuân thủ schema (`error.code` là mã máy chuẩn; `error.message` dùng tiếng Việt ở các module nghiệp vụ và có thể dùng tiếng Anh ở các endpoint Auth như ví dụ mục 2.1):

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
| `400 Bad Request`   | `INVALID_JSON`                | Payload JSON gửi lên sai cú pháp, không parse được.                              |
| `400 Bad Request`   | `INVALID_CODE`                | Mã xác thực email không đúng, hết hạn hoặc đã sử dụng.                             |
| `400 Bad Request`   | `INVALID_RESET_TOKEN`          | Token đặt lại mật khẩu không đúng, hết hạn hoặc đã sử dụng.                       |
| `401 Unauthorized`  | `UNAUTHORIZED`                | Thiếu hoặc JWT token hết hạn / không hợp lệ.                                       |
| `401 Unauthorized` | `INVALID_SERVICE_TOKEN` | Thiếu hoặc sai service JWT Ed25519 (với receiver đã cấu hình và API key hợp lệ). |
| `403 Forbidden`     | `EMAIL_NOT_VERIFIED`          | Tài khoản phải xác thực email trước khi đăng nhập.                                 |
| `403 Forbidden`     | `FORBIDDEN_ORIGIN`            | Thiếu hoặc sai header `Origin` so với `FRONTEND_ORIGIN` trên login/refresh/logout; `Referer` một mình không đủ. |
| `403 Forbidden`     | `FORBIDDEN_CINEMA_SCOPE`      | Staff/Manager cố gắng thao tác trên dữ liệu rạp khác ngoài phạm vi được phân công. |
| `403 Forbidden`     | `FORBIDDEN_ROLE`              | Vai trò người dùng không có quyền truy cập endpoint này.                           |
| `403 Forbidden`     | `BOOKING_FORBIDDEN`           | Chỉ còn dùng khi Guest thiếu hoặc sai capability token trên booking Guest (hủy hold). Booking của người khác trả `404 BOOKING_NOT_FOUND` (#158). |
| `404 Not Found`     | `SIMULATOR_DISABLED`          | Payment simulator bị tắt hoặc không được bật tường minh trong môi trường.          |
| `404 Not Found`     | `RESOURCE_NOT_FOUND`          | Tài nguyên không tồn tại (`MOVIE_NOT_FOUND`, `SHOWTIME_NOT_FOUND`, etc.).          |
| `404 Not Found`     | `TICKET_NOT_FOUND`            | Credential vé không tồn tại hoặc đã bị thu hồi.                                    |
| `409 Conflict`      | `CONFLICT`                    | Tài nguyên hoặc email đăng ký đã tồn tại.                                          |
| `409 Conflict`      | `SEAT_ALREADY_HELD`           | Ghế đã có người khác giữ chỗ trong vòng 10 phút hoặc đã bán.                       |
| `409 Conflict`      | `SHOWTIME_OVERLAP`            | Suất chiếu mới bị trùng thời gian với suất chiếu khác trong cùng phòng.            |
| `409 Conflict`      | `ROOM_CHANGE_NOT_ALLOWED`     | Không thể đổi phòng chiếu khi suất chiếu không còn ở trạng thái `draft` hoặc đã có ghế giữ/đặt. |
| `409 Conflict`      | `TICKET_ALREADY_CHECKED_IN`   | Vé đã được quét QR check-in trước đó.                                              |
| `409 Conflict`      | `TICKET_NOT_VALID`            | Vé hoặc booking không ở trạng thái hợp lệ.                                         |
| `409 Conflict`      | `SHOWTIME_NOT_ELIGIBLE`       | Suất chiếu không đủ điều kiện soát vé.                                             |
| `409 Conflict`      | `CANCELLATION_IN_PROGRESS`    | Cancellation intent đang chặn soát vé.                                             |
| `409 Conflict`      | `IDEMPOTENCY_CONFLICT`        | Header `Idempotency-Key` gửi lên với payload khác so với yêu cầu trước đó.         |
| `409 Conflict`      | `PAYMENT_IN_PROGRESS`         | Cùng Idempotency-Key đã có giao dịch đang xử lý.                                    |
| `409 Conflict`      | `PAYMENT_ALREADY_PROCESSED`   | Booking đã có một giao dịch thanh toán terminal không thể tạo lại.                 |
| `409 Conflict`      | `SHOWTIME_NOT_OPEN`           | Suất chiếu không còn `on_sale` hoặc đã đến giờ chiếu khi tạo booking.              |
| `404 Not Found`     | `SEAT_NOT_FOUND`               | Một hoặc nhiều ghế không thuộc suất chiếu/phòng đã chọn.                           |
| `409 Conflict`      | `SEAT_PRICE_NOT_CONFIGURED`    | Loại ghế được chọn chưa có giá cho suất chiếu.                                     |
| `404 Not Found`     | `PRODUCT_NOT_FOUND`            | Một hoặc nhiều combo không tồn tại.                                                |
| `409 Conflict`      | `PRICE_INVALID`                | Giá ghế đọc từ database không phải số nguyên không âm.                             |
| `409 Conflict`      | `BOOKING_AMOUNT_OUT_OF_RANGE`  | Tổng tiền booking không nằm trong giới hạn số nguyên của database.                 |
| `429 Too Many Req.` | `BOOKING_HOLD_LIMIT_EXCEEDED`  | Owner đã đạt giới hạn số ghế được giữ đồng thời.                                  |
| `404 Not Found`     | `BOOKING_NOT_FOUND`           | Booking không tồn tại hoặc không thuộc người gọi (hủy booking, nhả hold, Payment process/read): hai trường hợp không phân biệt được (#158). |
| `503 Unavailable`   | `BOOKING_ACCESS_UNAVAILABLE`   | Guest checkout token chưa được cấu hình secret phía server.                        |
| `409 Conflict`      | `RESOURCE_IN_USE`             | Không thể xóa/sửa tài nguyên đang được tham chiếu (rạp còn phòng, phòng còn lịch chiếu, ghế đã dùng). |
| `410 Gone`          | `LOOKUP_VERIFICATION_REQUIRED` | Endpoint `GET /api/v1/tickets/lookup` đã ngừng hỗ trợ; cần xác minh OTP qua `POST`. |
| `413 Payload Large` | `PAYLOAD_TOO_LARGE`           | Kích thước request body vượt quá giới hạn cho phép (`100kb`).                      |
| `415 Unsupported Media Type` | `UNSUPPORTED_MEDIA_TYPE` | Charset hoặc Content-Encoding của JSON không được hỗ trợ. |
| `422 Unprocessable` | `CANCELLATION_TOO_CLOSE`      | Khách yêu cầu hủy vé nhưng cách giờ chiếu ít hơn 120 phút.                         |
| `422 Unprocessable` | `INVALID_STATUS_TRANSITION`   | Chuyển trạng thái suất chiếu không đúng luồng (`draft → on_sale → started → completed`) hoặc sửa suất đã chiếu. |
| `429 Too Many Req.` | `RATE_LIMITED` | Vượt quota Core/D-09 hoặc giới hạn độc lập D-06 (tra cứu vé, OTP, hủy vé). |
| `500 Server Error`  | `INTERNAL_SERVER_ERROR`       | Lỗi ngoại lệ chưa được xử lý tại backend.                                          |
| `503 Unavailable`   | `AUTH_NOT_CONFIGURED`         | Dịch vụ xác thực chưa được cấu hình (`AUTH_JWT_SECRET`, hoặc cấu hình mật khẩu `AUTH_PASSWORD_HASH_READ/WRITE` + `AUTH_PASSWORD_PEPPER` không hợp lệ, trả đồng nhất cho mọi email). |
| `503 Unavailable`   | `AUTH_UNAVAILABLE`            | Dịch vụ xác thực không khả dụng (chưa kết nối cơ sở dữ liệu).                      |
| `503 Unavailable` | `INTERNAL_AUTH_UNAVAILABLE` | Cấu hình xác thực nội bộ hoặc service identity phía nhận không khả dụng; fail closed. |
| `503 Unavailable`   | `AUTH_DATABASE_UNAVAILABLE`   | Không thể xác minh quyền tài khoản từ database (fail-closed).                      |
| `503 Unavailable`   | `ADMIN_USER_DATABASE_UNAVAILABLE` | Không thể truy cập dữ liệu quản lý tài khoản (`/admin/users`).                 |
| `503 Unavailable`   | `LOOKUP_UNAVAILABLE`          | Dịch vụ tra cứu vé OTP chưa cấu hình secret hoặc mailer.                           |
| `503 Unavailable`   | `NOTIFICATION_UNAVAILABLE`    | Dịch vụ gửi email xác thực chưa được cấu hình (`SMTP_HOST`/`SMTP_FROM`), hoặc Admin tạo Staff mà gửi mã thất bại. `POST /auth/register` công khai không trả mã này khi SMTP đang lỗi, xem `docs/a06-auth-cinema.md` (#110). |
| `503 Unavailable`   | `DATABASE_UNAVAILABLE`        | Database chưa khả dụng cho D-07.                                                   |
| `503 Unavailable`   | `SERVICE_UNAVAILABLE`         | Dịch vụ phụ thuộc hoặc cơ sở dữ liệu chưa sẵn sàng; bao gồm public Auth gate hoặc D-09 limiter saturation.              |

D-09 giới hạn theo client IP/process: Core 600 request/phút, `POST /auth/login` 30/15 phút, register 5/15 phút, verify-email 10/15 phút, `POST /auth/forgot-password` 5/15 phút, `POST /auth/reset-password` 10/15 phút, `POST /bookings` và `POST /bookings/:id/cancel` 20/phút. Health/readiness, D-06 lookup request/verify và OPTIONS được xử lý theo policy riêng. Vượt quota trả `429 RATE_LIMITED`; bảng limiter đạt dung lượng tối đa trả `503 SERVICE_UNAVAILABLE` mà không evict bộ đếm đang hoạt động. Hai trường hợp đều có `Retry-After` và `Cache-Control: no-store`. Production Auth mặc định đóng; chỉ bật sau khi `D09_PROXY_MODE=trusted` đã cấu hình ingress IP chính xác và công khai `D09_PUBLIC_AUTH_ENABLED=true`.

### 1.4. Cơ Chế Xác Thực & Phân Quyền

1. **Khách hàng & Quản trị viên (Client $\rightarrow$ Server):**
   - Header: `Authorization: Bearer <ACCESS_TOKEN>`
   - Access Token có thời hạn **15 phút**, Refresh Token có thời hạn **7 ngày** (kèm cơ chế rotation).
   - Với A-07, khi role thay đổi, access token mang role cũ bị từ chối. Khi Admin đổi role (mọi thay đổi, nâng hoặc hạ quyền), authorization version tăng và refresh sessions bị thu hồi; access token cũ luôn bị từ chối kể cả khi role được khôi phục. Người dùng phải đăng nhập lại. Phân công rạp được đọc lại từ database ở request tiếp theo. Client xóa cache dữ liệu khi nhận thấy role hoặc danh sách rạp thay đổi.
   - `GET /users/me`: Staff/Manager nhận `cinemaIds` là toàn bộ phân công; `cinemaId` chỉ có giá trị khi đúng một rạp, còn lại là `null`. `GET /users/me` và `/admin/users` trả `Cache-Control: no-store`.
   - Với API hỗ trợ Guest/Customer, `optionalAuthenticate` chỉ cho Guest khi không có header Authorization. Header có token không hợp lệ, role/version đã thu hồi phải bị từ chối; lỗi database trả 503. `verifyAccessToken` chỉ kiểm tra token, không thay thế authorization trực tiếp từ database. Việc áp dụng vào Booking/Payment cần phối hợp Role C.
2. **Giao tiếp nội bộ (Service $\rightarrow$ Service):**
   - Header: `X-Internal-Api-Key: <INTERNAL_API_SECRET>`.
   - D-12 Phase 1: cả ba endpoint Core/Payment đang triển khai yêu cầu thêm `X-Internal-Service-Token` (Ed25519/EdDSA, signed TTL ≤ 60 giây, scope/issuer/audience cố định). HMAC vẫn bắt buộc trên signed callbacks; ba endpoint Notification đã có receiver D-11 (#145), yêu cầu thêm signed envelope và correlation proof như §3.3–3.5.
   - Chỉ cho phép các dịch vụ Express nội bộ trong cụm Docker trao đổi với nhau.

---

## 2. Danh Mục Public APIs (`/api/v1/*`)

### 2.1. Role A – Authentication, Users, Cinemas & Rooms (`core-service:3000`)

| Method   | Endpoint                          | Quyền hạn              | Mô tả                                                         |
| -------- | --------------------------------- | ---------------------- | ------------------------------------------------------------- |
| `POST`   | `/api/v1/auth/register`           | Public                 | Đăng ký tài khoản Customer                                    |
| `POST`   | `/api/v1/auth/verify-email`       | Public                 | Xác thực email bằng mã OTP và mật khẩu                            |
| `POST`   | `/api/v1/auth/forgot-password`    | Public                 | Yêu cầu liên kết đặt lại mật khẩu (luôn `202`)                |
| `POST`   | `/api/v1/auth/reset-password`     | Public                 | Đặt mật khẩu mới bằng token một lần                           |
| `POST`   | `/api/v1/auth/login`              | Public                 | Đăng nhập lấy Access Token và cookie refresh                      |
| `POST`   | `/api/v1/auth/refresh`            | Public                 | Đổi Refresh Token lấy Access Token mới                        |
| `POST`   | `/api/v1/auth/logout`             | Public (Refresh Token) | Đăng xuất và thu hồi Refresh Token trong DB                   |
| `GET`    | `/api/v1/users/me`                | Authenticated          | Lấy thông tin tài khoản đang đăng nhập                        |
| `PATCH`  | `/api/v1/users/me`                | Authenticated          | **Ngoài phạm vi, chưa triển khai** (cập nhật hồ sơ cá nhân)    |
| `GET`    | `/api/v1/admin/users`             | Admin                  | Danh sách người dùng và các rạp được phân công (50 người/trang) |
| `PUT`    | `/api/v1/admin/users/:id`         | Admin                  | Thay thế vai trò và danh sách rạp của tài khoản hiện có |
| `POST`   | `/api/v1/admin/users`             | Admin                  | Tạo tài khoản Staff, phân công rạp và gửi OTP xác thực email |
| `PATCH`  | `/api/v1/admin/users/:id`         | Admin                  | Cập nhật một phần vai trò hoặc danh sách rạp |
| `POST`   | `/api/v1/admin/users/:id/resend-verification` | Admin       | Gửi lại mã xác thực cho tài khoản Staff/Manager/Admin chưa xác thực (3 mã/15 phút) |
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

`POST /api/v1/admin/users` nhận `{ "email", "password", "cinemaIds" }` để tạo Staff. Admin đặt mật khẩu ban đầu và phải chuyển riêng cho nhân viên qua kênh an toàn; hệ thống gửi mã OTP đến email nhân viên, tài khoản chỉ đăng nhập được sau khi xác thực. Email trùng trả `409`. Mã OTP được lưu và commit trước, chỉ gửi sau commit (token ID là event ID Notification). Gửi lỗi *đã biết là chưa gửi* trả `503` và không để lại tài khoản; kết quả *chưa xác nhận* (`NOTIFICATION_DELIVERY_UNCONFIRMED`) trả `503` nhưng giữ tài khoản và mã, vì mã có thể đã tới; dùng `POST /api/v1/admin/users/:id/resend-verification` (`202`, `404` nếu không phải tài khoản đặc quyền chưa xác thực, `429` sau 3 mã/15 phút) để cấp mã mới. Không gửi lại tự động. Danh sách `cinemaIds` có thể rỗng và chỉ chứa rạp hợp lệ. Endpoint này chỉ tạo Staff; tài khoản Manager được cấp bằng cách đổi role qua `PATCH /api/v1/admin/users/:id`.

Ghế `couple` phải có `id` và `couplePairId` là UUID của ghế đôi đối ứng trong cùng payload; hai ghế phải liên kết hai chiều trong cùng phòng. Contract không yêu cầu hai ghế cùng hàng hoặc liền kề. Ghế thường/VIP không có `couplePairId`. Các ghế cũ chưa được ghép cần cấu hình lại trước khi hỗ trợ đặt ghế đôi.

#### Auth request/response examples

Giới hạn đầu vào: `email` tối đa 254 ký tự (được cắt khoảng trắng và chuyển chữ thường); `password` tối đa 128 ký tự, khi đăng ký hoặc tạo Staff cần tối thiểu 8 ký tự gồm chữ hoa, chữ thường và chữ số. Vi phạm trả `400 VALIDATION_ERROR`. `login`, `refresh`, `logout` trả `403 FORBIDDEN_ORIGIN` khi header `Origin` thiếu hoặc không khớp chính xác `FRONTEND_ORIGIN` (`Referer` một mình không đủ). Ở production, `FRONTEND_ORIGIN` thiếu/không hợp lệ/không phải HTTPS trả `503 AUTH_NOT_CONFIGURED` cho cả ba endpoint; `AUTH_JWT_SECRET` ngắn hơn 32 byte UTF-8 làm tiến trình thoát (exit 1) lúc khởi động ở production, không phải HTTP 503; ở môi trường không phải production, khóa ngắn trả `503 AUTH_NOT_CONFIGURED` khi login/refresh cần ký token (logout không ký token nên không phụ thuộc khóa này). Từ #158 login, verify-email, register, tạo Staff và reset mật khẩu trả `503 AUTH_NOT_CONFIGURED` trước mọi truy vấn DB, đồng nhất cho email lạ/scrypt/bcrypt, khi cấu hình mật khẩu không hợp lệ: `AUTH_PASSWORD_HASH_READ` ∉ {`legacy`,`dual`}, `AUTH_PASSWORD_HASH_WRITE` ∉ {`scrypt`,`bcrypt`}, writer `bcrypt` mà reader không phải `dual`, hoặc reader `dual` thiếu/ngắn `AUTH_PASSWORD_PEPPER` (< 32 byte).

`POST /api/v1/auth/register`

```json
// request
{ "email": "customer@example.com", "password": "P@ssw0rd123" }
// 202 response (giống hệt dù email đã có tài khoản hay chưa, và cả khi SMTP đang lỗi, không có userId)
{
  "data": {
    "email": "customer@example.com",
    "message": "If the address can be used, an email with the next steps has been sent."
  }
}
// 503 response — chưa cấu hình dịch vụ gửi email xác thực (cấu hình thiếu giống nhau cho mọi tài khoản)
{
  "error": {
    "code": "NOTIFICATION_UNAVAILABLE",
    "message": "Email could not be sent. Please try again later.",
    "details": null
  }
}
```

`POST /api/v1/auth/forgot-password` nhận `{ "email" }` và trả cùng phản hồi `202 { "data": { "message": "..." } }` cho yêu cầu hợp lệ dù email có tài khoản hay không. `POST /api/v1/auth/reset-password` nhận `{ "token", "password" }` và trả `200 { "data": { "passwordReset": true } }` hoặc `400 INVALID_RESET_TOKEN`. Token nằm trong phần fragment của liên kết `/reset-password#token=...` (không đi vào log máy chủ hay Referer), hiệu lực 30 phút và dùng một lần.

Mỗi tài khoản đã xác thực có tối đa 3 lượt gửi trong 60 phút, cách nhau ít nhất 60 giây. Khi chạm các giới hạn theo tài khoản, phản hồi vẫn là `202` và không gửi thêm email. Liên kết đã gửi vẫn dùng được nếu còn hạn và chưa dùng khi lượt gửi mới đang chờ hoặc thất bại. Khi SMTP chấp nhận email mới, các liên kết cũ hơn hết hiệu lực. Nếu gửi thất bại, hệ thống giữ dòng token mới, đánh dấu `used: true` và vẫn tính lượt đó vào cả hai giới hạn theo tài khoản.

Quyết định bảo mật (#110): `register` không bao giờ trả `409` cho email đã có tài khoản. Đăng ký lại email chưa xác thực thay mật khẩu và vô hiệu mã cũ khi gửi mã mới (tối đa 3 mã mỗi 15 phút trên mỗi email); email đã xác thực nhận email thông báo và tài khoản không đổi. Admin tạo Staff (`POST /api/v1/admin/users`) vẫn nhận `409` vì đã xác thực quyền Admin.

`POST /api/v1/auth/verify-email`

```json
// request
{ "email": "customer@example.com", "code": "849201", "password": "P@ssw0rd123" }
// 200 response
{ "data": { "email": "customer@example.com", "emailVerified": true } }
```

Mật khẩu tuân theo cùng quy tắc với đăng ký và phải khớp mật khẩu hiện tại. Mã sai, hết hạn, đã dùng hoặc mật khẩu không khớp đều trả `400 INVALID_CODE` với cùng nội dung. Mật khẩu không khớp không làm mất hiệu lực mã. Tài khoản do Admin tạo dùng mật khẩu Admin đã đặt.

`POST /api/v1/auth/login`

```json
// request
{ "email": "customer@example.com", "password": "P@ssw0rd123" }
// 200 response
{
  "data": {
    "accessToken": "<JWT>",
    "userId": "<UUID>",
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
// Cookie: cinema_refresh=<HttpOnly>; X-Session-User: <UUID>; Origin: <FRONTEND_ORIGIN>
// 200 response
{
  "data": {
    "accessToken": "<NEW_JWT>",
    "userId": "<UUID>",
    "expiresIn": 900
  }
}
// 401 response — token hết hạn, đã bị thu hồi hoặc không hợp lệ
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Invalid credentials or refresh token",
    "details": null
  }
}
```

`POST /api/v1/auth/logout`

Logout dùng cookie HttpOnly, header `X-Session-User` và header `Origin` khớp chính xác `FRONTEND_ORIGIN` (không chấp nhận chỉ `Referer`); không yêu cầu Bearer Access Token. Ở production, login/refresh/logout trả `503 AUTH_NOT_CONFIGURED` khi `FRONTEND_ORIGIN` thiếu, không hợp lệ hoặc không phải HTTPS. `AUTH_JWT_SECRET` ngắn hơn 32 byte UTF-8 làm tiến trình thoát (exit 1) lúc khởi động ở production; logout không ký token nên không phụ thuộc khóa này. Cookie refresh được đọc bằng `cookie-parser` (gắn vào router `/auth`, không bí mật ký) kèm kiểm tra header thô: đúng một cặp `cinema_refresh`, giá trị giải mã được, và cookie JSON `j:` không bao giờ được tin; trùng hoặc sai định dạng trả `400`.

```json
// Cookie: cinema_refresh=<HttpOnly>; X-Session-User: <UUID>; Origin: <FRONTEND_ORIGIN>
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
| `GET`    | `/api/v1/movies`               | Public        | Lấy danh sách phim (phân trang, lọc theo `status`, `genre`, `format`, `cinemaId`, `date`, `timeSlot`) |
| `GET`    | `/api/v1/movies/search`        | Public        | Tìm kiếm phim theo từ khóa `q` và gợi ý autocomplete (`limit`)                                                   |
| `GET`    | `/api/v1/movies/:id`           | Public        | Lấy chi tiết phim, diễn viên, đạo diễn, trailer và suất chiếu liên quan                                          |
| `POST`   | `/api/v1/movies`               | Admin         | Thêm phim mới vào danh mục                                                                                       |
| `PATCH`  | `/api/v1/movies/:id`           | Admin         | Cập nhật thông tin hoặc trạng thái phim (`now_showing`, `coming_soon`, `ended`)                                  |
| `DELETE` | `/api/v1/movies/:id`           | Admin         | Xóa phim (chặn `409 RESOURCE_IN_USE` nếu phim đang có suất chiếu)                                               |
| `GET`    | `/api/v1/showtimes`            | Public        | Lấy danh sách suất chiếu (lọc theo `cinemaId`, `movieId`, `date`, `status`)                                      |
| `GET`    | `/api/v1/admin/showtimes`      | Admin/Manager | Lọc theo rạp được cấp, phân trang theo trạng thái (mặc định on_sale). Có movieArchived, Cache-Control no-store. |
| `GET`    | `/api/v1/showtimes/:id`        | Public        | Chi tiết suất kèm giá. Phim đã lưu trữ trả 404                                                                   |
| `POST`   | `/api/v1/showtimes`            | Admin/Manager | Tạo suất chiếu mới kèm bảng giá (kiểm tra chống trùng phòng $\ge 15$ phút dọn phòng)                             |
| `PATCH`  | `/api/v1/showtimes/:id`        | Admin/Manager | Đổi phim chỉ khi còn nháp và chưa giữ ghế hoặc đặt vé. 409 nếu dữ liệu đã thay đổi.                                                                                 |
| `PATCH`  | `/api/v1/showtimes/:id/status` | Admin/Manager | Chuyển trạng thái suất chiếu (`draft` $\rightarrow$ `on_sale` $\rightarrow$ `started` $\rightarrow$ `completed`) |
| `GET`    | `/api/v1/prices`               | Public        | Xem bảng giá vé cơ sở theo suất chiếu                                                                            |
| `POST`   | `/api/v1/prices`               | Admin/Manager | Thiết lập giá theo loại ghế (`standard`, `vip`, `couple`)                                                        |
| `PATCH`  | `/api/v1/prices/:id`           | Admin/Manager | Điều chỉnh mức giá vé                                                                                            |
| `GET`    | `/api/v1/reports/revenue`      | Admin/Manager | Báo cáo doanh thu (theo rạp, phim, khoảng thời gian; Manager bị giới hạn theo `cinemaId`)                        |
| `GET`    | `/api/v1/reports/occupancy`    | Admin/Manager | Báo cáo tỷ lệ lấp đầy ghế theo suất chiếu và theo rạp                                                            |
| `GET`    | `/api/v1/admin/products`       | Admin         | Danh sách combo bắp nước quản trị (`?page=&limit=&q=&isActive=`, `Cache-Control: no-store`)                      |
| `POST`   | `/api/v1/admin/products`       | Admin         | Tạo mới combo bắp nước (`name`, `priceVnd`, `imageUrl`, `description`, `isActive`)                               |
| `PATCH`  | `/api/v1/admin/products/:id`   | Admin         | Cập nhật combo hoặc bật/tắt `isActive` (không ảnh hưởng price snapshot đơn cũ)                                   |
| `DELETE` | `/api/v1/admin/products/:id`   | Admin         | Xóa combo nếu chưa có trong `booking_items` (đã dùng trả `409 RESOURCE_IN_USE`)                                  |

Manager không truyền `cinemaId` sẽ nhận báo cáo tổng hợp trên tất cả rạp đang được phân công; khi truyền `cinemaId`, rạp đó phải thuộc phạm vi phân công. Manager chưa được phân công bị từ chối với `403 FORBIDDEN_CINEMA_SCOPE`.

---

### 2.3. Role C – Bookings, Seat Hold, Products & Payment Simulator

#### a) Thực thi tại `core-service:3000` (Quản lý Đặt chỗ & Giữ ghế):

| Method | Endpoint                          | Quyền hạn      | Mô tả                                                                                                                                           |
| ------ | --------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/showtimes/:id/seats`     | Public         | Lấy sơ đồ ghế suất chiếu và trạng thái thời gian thực (`available`, `held`, `sold`)                                                           |
| `GET`  | `/api/v1/products`                | Public         | Lấy danh mục bắp nước, combo đính kèm đơn đặt vé                                                                                                |
| `POST` | `/api/v1/bookings`                | Public/Auth    | Tạo đơn đặt vé Customer hoặc Guest; Guest nhận checkout token ngắn hạn, khóa ghế nguyên tử **10 phút**                                          |
| `DELETE` | `/api/v1/bookings/:id/hold`      | Customer/Guest | Giải phóng nguyên tử toàn bộ ghế đang giữ của đúng booking; Customer dùng JWT, Guest dùng `X-Guest-Checkout-Token`                               |
| `GET`  | `/api/v1/bookings/me`             | Customer       | Lịch sử booking của đúng tài khoản; lọc theo trạng thái/ngày và phân trang                                                                        |
| `GET`  | `/api/v1/bookings/:referenceCode` | Customer       | Chi tiết booking; truy vấn luôn kèm `bookings.user_id = userId`, booking của người khác được trả như không tồn tại (`404`)                        |
| `GET`  | `/api/v1/admin/bookings`          | Admin/Manager  | Danh sách quản trị; Admin toàn hệ thống, Manager chỉ cinema trong live `cinemaIds`; filter trạng thái/cinema/ngày/mã, pagination và sort allowlist; UI thuộc B-10 |
| `POST` | `/api/v1/bookings/:id/cancel`     | Customer/Guest | Customer dùng JWT; Guest dùng OTP D-06; kiểm tra trước giờ chiếu $\ge 120$ phút, hoàn tiền và giải phóng ghế                                    |

**SeatMap response:** API trả `data` là danh sách ghế của phòng thuộc suất chiếu, sắp xếp theo hàng và số ghế. Mỗi phần tử có `seatId`, `rowLabel`, `seatNumber`, `seatType`, `status`, `amountVnd` và `couplePairId`; `amountVnd` là đơn giá của một ghế lấy theo `seatType`, và là `null` nếu loại ghế chưa có giá. Với cặp `couple`, mỗi ghế trong cặp có đơn giá riêng trên record của mình; tổng tiền cộng đơn giá của cả hai ghế. Ghế `held` chỉ được trả về trạng thái `held` khi `hold_expires_at > clock_timestamp()`; tại đúng thời điểm hết hạn hoặc sau đó trả `available`. Ghế đã bán vẫn là `sold`. Thiếu record `showtime_seats` của bất kỳ ghế nào trong phòng là dữ liệu chưa hoàn chỉnh: API trả HTTP 500, không trả snapshot khả dụng sai. `couplePairId` chỉ được trả khi hai ghế đều là `couple`, cùng phòng và liên kết hai chiều; liên kết ngoài phòng, sai kiểu hoặc một chiều được trả `null`. Client không được chọn ghế `couple` với liên kết không hợp lệ. API không trả người dùng/booking đang giữ và không tạo giữ chỗ.

```json
{
  "data": [
    {
      "seatId": "11111111-1111-4111-8111-111111111111",
      "rowLabel": "A",
      "seatNumber": 1,
      "seatType": "standard",
      "status": "available",
      "amountVnd": 85000,
      "couplePairId": null
    }
  ]
}
```

**Công khai và identity:** API chỉ trả snapshot khi suất `on_sale` và `starts_at > clock_timestamp()`; suất không tồn tại, draft, đã bắt đầu hoặc không còn mở bán đều trả `404 RESOURCE_NOT_FOUND`. Response giữ `data` là mảng; client gắn snapshot với `showtimeId` của request, không suy ra identity từ mảng rỗng. Snapshot không bảo đảm quyền đặt vé: Booking phải kiểm tra lại trong transaction.

**Phạm vi còn mở — Role B:** Điều kiện trên chỉ áp dụng cho SeatMap. API Role B `GET /showtimes?status=draft` và `GET /showtimes/:id` hiện vẫn công khai thông tin suất draft; màn hình quản trị đang dùng API danh sách này. Role B cần xử lý discovery trong PR riêng, đồng thời tách hoặc bảo vệ API quản trị; không được xem yêu cầu hạn chế discovery là đã hoàn tất trong C-03.

**Đồng bộ lựa chọn và refresh SeatMap:** Trang `/booking/showtimes/:showtimeId/seats` tải snapshot thật khi mở, làm mới mỗi 30 giây khi trang hiển thị và khi quay lại tab; không áp dụng response cũ khi người dùng đã đổi suất chiếu. Mỗi snapshot mới reconcile `selectedSeatIds`: chỉ giữ ghế available có giá, và loại cả cặp couple nếu một ghế không khả dụng hoặc thiếu giá. Danh sách ghế và tổng tiền tính lại từ lựa chọn đã reconcile. Nếu tải hoặc refresh thất bại, trang hiển thị lỗi thay vì cho chọn từ snapshot cũ. `/booking/demo` vẫn chỉ dùng dữ liệu mẫu. Trang snapshot chưa giữ ghế hay tạo booking; C-07 chịu trách nhiệm tích hợp vào luồng checkout và Booking phải kiểm tra lại trạng thái và giá trong transaction.

**Tích hợp liên PR:** C-03 là implementation dùng chung cho endpoint này; các PR đặt vé phải giữ route C-03 và các regression tests (room isolation, missing record, couple pair, expiry và `Cache-Control: no-store`), không thay bằng một GET có ghi database. Nếu cần dọn hold hết hạn, thực hiện riêng khỏi GET. Booking phải kiểm tra lại eligibility, trạng thái ghế và giá trong transaction; C-07 không được cho đặt suất draft hoặc ghế thiếu giá. Chính sách công khai mới vẫn cần Role B xác nhận; relationship Cinema/Room/Seat và Showtime/Pricing cũng cần Role A và Role B xác nhận tương ứng.

#### b) Thực thi tại `payment-service:3001` (Cổng Thanh Toán Giả Lập):

| Method | Endpoint                      | Quyền hạn   | Mô tả                                                                                                          |
| ------ | ----------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/payments/process`    | Customer/Guest | Customer phải sở hữu booking theo JWT; Guest dùng `X-Guest-Checkout-Token` nhận khi tạo booking. **Bắt buộc:** `Idempotency-Key`. |
| `GET`  | `/api/v1/payments/:bookingId` | Customer       | Yêu cầu JWT và xác minh booking thuộc người dùng; Guest xem kết quả từ response thanh toán và tra cứu vé qua D-06 OTP. |

---

### 2.4. Role D – Tickets, QR Code, Staff Check-in & System (`core-service:3000`)

| Method | Endpoint                          | Quyền hạn     | Mô tả                                                                                                                        |
| ------ | --------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET` | `/api/v1/tickets/lookup` | Public | Legacy endpoint disabled; HTTP 410. |
| `POST` | `/api/v1/tickets/lookup/request` | Public | D-06: IP limit 30/15 phút trước truy vấn (429 khi vượt); cặp booking/email khớp với booking confirmed có ticket tiêu quota email 6 và booking 8/15 phút. Không khớp hoặc hết quota email/booking: generic 202, không tạo challenge hay gửi OTP. Booking đã cancelled không được cấp OTP mới; không thể dùng OTP hết hạn để xác nhận lại kết quả hủy. |
| `POST` | `/api/v1/tickets/lookup/verify` | Public | Xác minh OTP một lần, trả thông tin vé/QR và manualCode sau xác minh; no-store. |
| `POST` | `/api/v1/tickets/check-in`        | Staff/Manager | Soát vé qua quét mã QR tại cổng rạp. Ràng buộc theo `cinemaId` và chống check-in lặp. JWT, role cinema scope, mã QR, lỗi 409. Quota riêng 120 yêu cầu/phút theo tài khoản (`429`, `Retry-After`), cộng với giới hạn IP toàn cục 600/phút |
| `GET`  | `/api/v1/showtimes/:id/attendees` | Staff/Manager | Danh sách khán giả đã đặt vé và tình trạng check-in theo suất chiếu. Staff/Manager, phân trang, giới hạn theo rạp            |
| `GET` | `/api/v1/check-in/showtimes` | Staff/Manager | Danh sách suất chiếu thuộc rạp được phân công, phân trang |
| `GET`  | `/api/v1/health`                  | Public        | Kiểm tra liveness trạng thái hoạt động của dịch vụ Express                                                                   |
| `GET`  | `/api/v1/ready`                   | Public        | Kiểm tra kết nối cơ sở dữ liệu PostgreSQL                                                                                    |

---

## 3. Danh Mục Internal APIs (`/internal/v1/*`)

Các endpoint nội bộ chỉ phục vụ giao tiếp server-to-server. **Bắt buộc** `X-Internal-Api-Key` và, đối với ba endpoint Core/Payment đang triển khai (payment-result, payment-access, refund), `X-Internal-Service-Token` theo [D-12 Phase 1](d12-service-auth.md). Các yêu cầu HMAC, timestamp, replay receipt và Idempotency-Key hiện có vẫn độc lập. Ba endpoint Notification đã có receiver độc lập từ #145; caller Ticket/D06 trong #155, Auth/C10 còn chờ tích hợp. Xem yêu cầu bắt buộc riêng của Notification bên dưới.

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
- **Response:** `200 OK` `{ "bookingId": "...", "status": "confirmed", "ticketsIssued": 2, "confirmedBooking": { ... } }` khi thành công; khi thất bại, `status` là `cancelled` và `ticketsIssued` là `0`.
- Trường `paidAt` trong kết quả thanh toán lấy từ `payments.paid_at`, do Payment Service ghi nhận khi xác nhận giao dịch thành công; với thanh toán đang chờ hoặc thất bại, giá trị là `null`. Core Service không ghi trực tiếp vào bảng `payments`.
- Trước khi tạo hoặc đọc Payment, Payment Service gọi
  `POST /internal/v1/bookings/:id/payment-access` với API key/HMAC để Core xác
  minh ownership, trạng thái Booking, tổng tiền và hold. Payment Service không
  đọc trực tiếp Booking/Seat.
- Nếu callback `succeeded` đến sau khi hold hết hạn, ghế không còn được giữ hoặc booking không còn pending, Core không xác nhận booking và không phát hành vé; trả lỗi `409`. Với simulator, Payment Service chuyển payment sang `refunded`, ghi `refunded_at` và trả lỗi để client không coi booking là đã xác nhận.

### 3.2. `POST /internal/v1/payments/refund`

**ADR-016:** Hợp đồng dưới đây mô tả legacy shared-DB; bị vô hiệu khi bật
`C10_PAYMENT_OWNERSHIP_ENABLED=true` trên Payment. Hai operation reservation/refund mới cùng DTO, state và security
được đặc tả tại [ADR-016](./decisions.md#adr-016--ranh-giới-payment-cho-c-10-hướng-được-thống-nhất-có-điều-kiện)
và extension `x-c10-ownership` trong OpenAPI; đã triển khai sau feature gate nhưng
chưa được nghiệm thu đầy đủ. Legacy refund không được phép bỏ qua reservation/fence sau cutover.

- **Bên gọi:** `core-service` $\rightarrow$ **Bên nhận:** `payment-service`
- **Mục đích:** Yêu cầu hoàn tiền khi khách hủy vé hợp lệ trước giờ chiếu $\ge 120$ phút.
- **Xác thực:** Header `X-Internal-Api-Key` hợp lệ và `X-Internal-Service-Token` với scope `payment:refund` (Core → Payment).
- **Idempotency:** Bắt buộc gửi `Idempotency-Key: refund:<paymentId>`; `paymentId` phải là payment thuộc `bookingId` trong request. Payment Service lưu kết quả theo key. Gửi lại cùng key và cùng `paymentId`, `bookingId`, `amountVnd` trả cùng `refundId` và trạng thái hiện tại, không tạo refund lần hai. Cùng key nhưng payload khác trả `409 IDEMPOTENCY_CONFLICT`.
- **Request Body:**
  ```json
  {
    "paymentId": "5f1a2b3c-4d5e-6f7a-8b9c-0d1e2f3a4b5c",
    "bookingId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    "amountVnd": 255000,
    "reason": "Customer cancellation before 120 minutes"
  }
  ```
- **Response:** `200 OK` `{ "refundId": "uuid", "paymentId": "uuid", "status": "refunded", "refundedAt": "..." }`. Retry sau khi refund hoàn tất trả lại chính response này.
- **Refund đang xử lý:** `202 Accepted` `{ "refundId": "uuid", "paymentId": "uuid", "status": "pending" }`; retry cùng key tiếp tục trả `202` cho đến khi xác nhận hoàn tiền, sau đó trả `200` với cùng `refundId`.
- **Refund bị từ chối dứt khoát:** `422 REFUND_FAILED` chỉ khi provider xác nhận không có refund. Giữ Payment `succeeded`; cancellation bị từ chối và Booking/Ticket không đổi. Retry cùng key trả lại kết quả thất bại, không phát sinh refund mới.
- **Lỗi khác:** `404 PAYMENT_NOT_FOUND` hoặc `PAYMENT_BOOKING_MISMATCH`; `409 IDEMPOTENCY_CONFLICT`. Chỉ ghi `payments.status = refunded` và `refunded_at` sau khi Payment Service xác nhận refund thành công.
- Timeout/lỗi mạng hoặc phản hồi không xác định phải giữ cancellation intent ở `refund_pending`; reconciliation retry bằng cùng key. Nếu Payment đã ghi `status = refunded`, đối chiếu `refunded_at` và cập nhật intent hiện có sang `refunded`, không tạo refund mới. Chỉ chuyển sang `failed` khi Payment Service xác nhận dứt khoát không có refund; Booking vẫn `confirmed`, Payment vẫn `succeeded`, Ticket vẫn `valid`, và D-07 cho phép check-in. `failed` là terminal, không tự động retry refund sau khi check-in được mở lại.

### 3.3–3.5. Notification Service (D-11)

**Bên gọi:** `core-service`; **bên nhận:** `notification-service:3002` trên mạng nội bộ. Không expose các endpoint này qua public proxy. Receiver độc lập đã có từ #145; #155 nối Ticket Issuance/D06. Registration, account-exists, password reset và C10 caller vẫn chưa được nghiệm thu qua REST.

**Security envelope bắt buộc cho cả ba POST:**

| Header | Yêu cầu |
|---|---|
| `X-Internal-Api-Key` | Khóa D11 riêng, kiểm tra constant-time |
| `X-Internal-Service-Token` | Ed25519 JWT, issuer core-service, audience notification-service, scope đúng endpoint, TTL tối đa 60 giây |
| `X-Internal-Source` | `core-service` |
| `X-Internal-Event-Id` | UUIDv4 lowercase, ổn định cho event |
| `X-Internal-Timestamp` | Unix seconds, 10 chữ số, tolerance 300 giây |
| `X-Internal-Signature` | HMAC-SHA256 hex lowercase, ký canonical envelope chứa hash exact raw JSON body, method/path/source/event/timestamp |
| `X-Request-Id` | UUIDv4 lowercase của caller |
| `X-Internal-Request-Id-Proof` | HMAC hex lowercase gắn correlation ID với envelope signature |

`Content-Type: application/json`; không nén body, tối đa 100 KiB. Receiver tạo request ID riêng và chỉ ghi parent ID đã xác minh. Không ghi payload, email body, OTP, credential hoặc secrets. Các schema strict từ chối field lạ; thời gian phải có timezone; email là một địa chỉ duy nhất.

| Endpoint | Scope | Trường bắt buộc | Trường tùy chọn / điều kiện |
|---|---|---|---|
| `/internal/v1/notifications/send-verification` | `notification:verification` | email, verificationCode, expiresAt | fullName; purpose = registration (mặc định) hoặc ticket-lookup; OTP 6 chữ số, expiry còn hạn và không quá 905 giây tại receiver |
| `/internal/v1/notifications/send-ticket` | `notification:ticket` | email, referenceCode, movieTitle, cinemaName, roomName, startsAt, tickets | seats, totalAmountVnd; 1–20 ticket, ticketId/seatLabel/status bắt buộc, status valid/used/cancelled; valid cần QR `ctk_v1_` + 43 ký tự base64url; manualCode nếu có: `ctm_v1_` + 32 hex lowercase; used/cancelled không mang credential; ticketId và seatLabel không trùng |
| `/internal/v1/notifications/send-cancellation` | `notification:cancellation` | email, referenceCode, movieTitle, refundAmountVnd, cancelledAt | Chỉ sau khi cancellation/refund hoàn tất; tiền VND nguyên không âm, tối đa Number.MAX_SAFE_INTEGER |

Các trường text có giới hạn theo OpenAPI/Zod; DTO Ticket không chứa plaintext credentials ở trạng thái used/cancelled. Caller Auth/C10 phải cung cấp ID và timestamp nghiệp vụ thực, không tự sinh lại event khi retry. Password reset/account-exists không được ép vào DTO OTP hiện tại; cần contract riêng được review.

**Response chung:** `202 {"accepted":true}` chỉ khi SMTP đã chấp nhận và receipt sent đã lưu, hoặc exact replay của sent receipt. Không chứng minh inbox delivery. Receipt processing/unknown trả 503, không tự gửi lại; cùng event ID khác fingerprint trả 409. Không có durable queue tiếp nhận trước SMTP trong increment này.

| HTTP | Ý nghĩa |
|---|---|
| 400 | Invalid JSON/body/DTO hoặc verification expiry |
| 401 | API key/service token/HMAC/source/correlation proof không hợp lệ |
| 409 | IDEMPOTENCY_CONFLICT |
| 413 | PAYLOAD_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 429 | RATE_LIMITED, Retry-After |
| 503 | INTERNAL_AUTH_UNAVAILABLE, NOTIFICATION_DELIVERY_UNCONFIRMED hoặc limiter/store unavailable; Retry-After nếu từ limiter |
| 500 | INTERNAL_SERVER_ERROR |

Lỗi theo `ErrorResponse`; mọi response có `Cache-Control: no-store`. Sender timeout tối đa 30 giây, không follow redirect; lỗi ambiguous không làm rollback nghiệp vụ đã commit. Xem [OpenAPI](openapi.yaml), [D11 caller integration](d11-business-callers.md), [D12 service auth](d12-service-auth.md). OpenAPI mô tả các constraint biểu diễn được; Zod và runtime kiểm tra thêm expiry tương đối, unique ticket IDs/seat labels, exact signature và receipt state. Không coi route/schema parity là full E2E.


---

## 4. Chi Tiết Một Số Payload Nghiệp Vụ Trọng Tâm

### 4.1. Tạo Booking Khóa Ghế (`POST /api/v1/bookings`)

- **Xác thực:** Customer gửi Bearer JWT; shared A-07 `authenticate` xác thực chữ ký rồi đọc lại `users` để kiểm tra tài khoản còn tồn tại, `email_verified = true`, role hiện tại và `authorization_version` khớp token. JWT của tài khoản chưa xác minh email, bị xóa hoặc đã đổi role/version trả `401`; lỗi truy vấn authorization trả `503 AUTH_DATABASE_UNAVAILABLE`. Guest không gửi JWT và phải cung cấp đủ `guestInfo.fullName`, `guestInfo.email`, `guestInfo.phone`. JWT có mặt nhưng không hợp lệ không được hạ cấp thành Guest.
- **Headers:** `Idempotency-Key` bắt buộc là UUID. Retry cùng key và payload/owner trả lại đúng booking; cùng key nhưng payload khác trả `409 IDEMPOTENCY_CONFLICT`.
- Client chỉ gửi `showtimeId`, `seatIds`, `combos` (ID và quantity) cùng `guestInfo` khi là Guest. Các trường `totalAmountVnd`, `unitPriceVnd`, `priceVnd` không được schema chấp nhận.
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
      "seatCount": 2,
      "guestCheckoutToken": "signed-booking-scoped-token"
    }
  }
  ```

- **Seat hold:** `available -> held`, với `heldByBookingId` và `holdExpiresAt = now + 10 minutes`.
- **Điều kiện mở bán:** Tạo hold chỉ thành công khi suất `on_sale` và `starts_at` lớn hơn thời gian PostgreSQL lúc kiểm tra. Các trạng thái khác hoặc suất đã đến giờ trả `409 SHOWTIME_NOT_OPEN`.
- **Giới hạn giữ ghế:** Một Customer hoặc một guest email (không phân biệt chữ hoa/thường) chỉ được giữ tối đa 20 ghế có hold còn hiệu lực trên tất cả suất chiếu. Request vượt giới hạn trả `429 BOOKING_HOLD_LIMIT_EXCEEDED` và rollback toàn bộ; idempotent replay không tiêu thêm quota. Owner được khóa bằng PostgreSQL advisory transaction lock để các request đồng thời không vượt giới hạn. Đây là quota nghiệp vụ, không phải anti-abuse hoàn chỉnh: Guest có thể đổi email để tạo identity mới. Production phải bổ sung rate limit theo IP/proxy cho `POST /bookings` trong #98; không được xem quota email như hàng rào chống giữ hết phòng.
- **Guest checkout token:** Response luôn có `guestCheckoutToken`: Guest nhận token scope `payment:process` gắn với `bookingId` và hết hạn không muộn hơn `holdExpiresAt`; token này cũng được dùng để hủy hold của chính booking. Customer nhận `null`. Token HMAC-SHA256 chứa `bookingId`, scope và hạn dùng (không chứa PII), được ký bằng `BOOKING_ACCESS_TOKEN_SECRET` cấu hình giống nhau ở Core/Payment; không ghi token vào log, URL hoặc localStorage. Response tạo/hủy hold có `Cache-Control: no-store`.
- **Khôi phục checkout trên client:** Không lưu Guest checkout token, thông tin liên hệ Guest hoặc JWT vào `sessionStorage`/`localStorage`. Nếu Guest tải lại trang, capability checkout không được khôi phục; lượt giữ ghế tự hết hạn sau tối đa 10 phút và Guest cần bắt đầu lại. Customer có thể tiếp tục đơn của chính mình sau khi xác thực lại: client chỉ lưu booking metadata, user ID và idempotency key trong sessionStorage, còn API vẫn xác minh ownership bằng JWT.
- **Ghế đôi:** Khi payload chọn một ghế `seatType = couple`, client phải gửi cả hai ghế trong cặp thông qua `couplePairId`; server đối chiếu trong transaction và từ chối nếu thiếu.
- **Giá:** `prices.amountVnd` là đơn giá của một ghế theo `seatType` trong suất chiếu; tổng tiền ghế bằng tổng đơn giá từng `seatId` đã chọn (do đó cặp `couple` tính cả hai ghế), cộng `booking_items.unitPriceVnd * quantity`. Client không gửi số tiền. Các hàng giá và sản phẩm được khóa trong transaction trước khi chụp giá; giá không hợp lệ trả `409 PRICE_INVALID`, tổng vượt PostgreSQL `integer` trả `409 BOOKING_AMOUNT_OUT_OF_RANGE`.
- **Combo:** tối đa 20 phần tử, mỗi `productId` chỉ xuất hiện một lần (không phân biệt chữ hoa/thường); `quantity` là số nguyên từ 1 đến 10. Product trùng trả `400 VALIDATION_ERROR`.
- **Guest:** `guestInfo.fullName`, `guestInfo.email`, `guestInfo.phone` tương ứng với `guest_full_name`, `guest_email`, `guest_phone`.
- **Truy cập chi tiết:** `GET /api/v1/bookings/:referenceCode` yêu cầu JWT Customer; repository truy vấn trực tiếp với cả `reference_code` và `bookings.user_id = userId`. Booking của Customer khác trả `404 BOOKING_NOT_FOUND` để không cung cấp tín hiệu tồn tại; Guest dùng luồng OTP D-06 và không truy cập API này.
- **Trạng thái hủy (additive, #158):** chi tiết của chủ sở hữu có thêm `cancellation: { status } | null` (`preparing`, `refund_pending`, `refunded`, `failed`, `completed`), lấy từ cancellation intent mới nhất; không có trong danh sách. Khi booking còn `confirmed` mà `status` là `preparing`, `refund_pending` hoặc `refunded`, yêu cầu hủy đang được xử lý nên client hiển thị chờ hoàn tiền và không mời hủy lại.
- **Lịch sử và quản trị:** `GET /api/v1/bookings/me` chỉ áp dụng `userId` từ token đã xác minh, không nhận user ID qua query. `GET /api/v1/admin/bookings` dùng A-07 live assignments: Admin không bị giới hạn, Manager bị giới hạn theo tất cả `cinemaIds`; gửi `cinemaId` ngoài phạm vi trả `403 FORBIDDEN_CINEMA_SCOPE`. Hai endpoint có `page/limit`, lọc trạng thái/ngày và `Cache-Control: no-store`. Admin list hỗ trợ `sortBy=createdAt|startsAt|status|totalAmountVnd|referenceCode` và `sortOrder=asc|desc`; giá trị khác bị từ chối. `limit` tối đa 100, `toDate` phải bằng hoặc sau `fromDate`.
- **Dữ liệu cá nhân tối thiểu:** history/detail Customer không trả `userId`, guest phone hoặc email. Admin list chỉ nhận `customer.displayName` của Guest và email đã che; không trả phone, JWT hoặc user ID. Chi tiết ghế/combo chỉ gồm nhãn, loại và snapshot đơn giá.
- **Booking/Payment/Ticket read state:** `booking.status` là trạng thái nghiệp vụ có thẩm quyền. `payment.status` và `payment.confirmationStatus` được trả như tín hiệu độc lập; `payment.status = succeeded` không được client diễn giải thành `booking.status = confirmed` khi confirmation còn `pending/processing`. `tickets.count/byStatus` chỉ là dữ liệu phát hành/read-only, không cho phép quản trị sửa trạng thái.
- **Tích hợp B-07 Reports:** summary của admin booking đếm cả bốn trạng thái và chỉ cộng doanh thu `confirmed`; endpoint Revenue của B-07 (#21) tiếp tục lấy dữ liệu confirmed với cùng cinema scope A-07 (#12).
- **Trạng thái Booking:** `pending | confirmed | cancelled | expired`. `pending` không chứng minh hold còn hiệu lực: phải kiểm tra tất cả ghế đang được giữ bởi booking và chưa hết hạn, kể cả trong Payment.
- **Trạng thái Seat:** `available | held | sold`.
- **Giải phóng hold:** `DELETE /api/v1/bookings/:id/hold` chỉ cho Customer sở hữu booking hoặc Guest gửi đúng `X-Guest-Checkout-Token`. Request hợp lệ chuyển booking sang `cancelled`, giải phóng nguyên tử tất cả ghế; request khác chủ sở hữu trả `403`.
- **Lỗi:** `400 VALIDATION_ERROR`, `403 FORBIDDEN_ROLE`, `404 SHOWTIME_NOT_FOUND` / `SEAT_NOT_FOUND` / `PRODUCT_NOT_FOUND`, `409 SHOWTIME_NOT_OPEN` / `SEAT_ALREADY_HELD` / `SEAT_PRICE_NOT_CONFIGURED` / `PRICE_INVALID` / `BOOKING_AMOUNT_OUT_OF_RANGE` / `BOOKING_HOLD_EXPIRED` / `IDEMPOTENCY_CONFLICT`, `429 BOOKING_HOLD_LIMIT_EXCEEDED`, `503 BOOKING_ACCESS_UNAVAILABLE`.
- **Truy cập chi tiết:** `GET /api/v1/bookings/:referenceCode` không công khai. Customer phải có Bearer JWT và repository luôn ràng buộc `bookings.user_id` với `userId` trong JWT. Guest không truy cập endpoint này; sử dụng luồng OTP D-06 để tra cứu vé.

```json
{
  "data": {
    "bookingId": "33333333-3333-4333-8333-333333333333",
    "referenceCode": "BK-33333333",
    "status": "pending",
    "totalAmountVnd": 180000,
    "createdAt": "2026-12-01T10:00:00.000Z",
    "showtime": {
      "showtimeId": "44444444-4444-4444-8444-444444444444",
      "startsAt": "2026-12-05T13:00:00.000Z",
      "movieTitle": "Mai",
      "cinemaId": "11111111-1111-4111-8111-111111111111",
      "cinemaName": "Cinema A",
      "roomName": "Phòng 1"
    },
    "seatCount": 2,
    "seats": [
      { "label": "A1", "seatType": "standard", "unitPriceVnd": 90000 },
      { "label": "A2", "seatType": "standard", "unitPriceVnd": 90000 }
    ],
    "items": [],
    "payment": { "status": "succeeded", "confirmationStatus": "processing" },
    "tickets": {
      "count": 0,
      "byStatus": { "valid": 0, "used": 0, "cancelled": 0 }
    }
  }
}
```

Ví dụ `GET /api/v1/admin/bookings?page=1&limit=20&status=confirmed&sortBy=createdAt&sortOrder=desc` dùng cùng item trên, thêm object `customer` `{type, displayName, emailMasked}`, `pagination` và `summary.totalBookings/byStatus/confirmedRevenueVnd`. OpenAPI là source of truth cho schema chi tiết và response mẫu.

### 4.2. Thanh Toán Giả Lập (`POST /api/v1/payments/process`)

- **Headers:**
  - `Idempotency-Key: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d`
  - Customer: `Authorization: Bearer <JWT>`; Payment Service xác minh người dùng sở hữu `bookingId`.
  - Guest: `X-Guest-Checkout-Token: <guestCheckoutToken>`; token phải đúng booking và chưa hết hạn.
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

- **Trạng thái thanh toán:** `pending -> succeeded | failed`; `succeeded -> refunded` khi hủy vé. Trạng thái Payment terminal không được hiểu đồng nghĩa với Booking đã xác nhận: response có `confirmationStatus` (`pending`, `processing`, `completed`, `refunded`, hoặc `not_required`) được cập nhật từ durable confirmation outbox.
- **Recovery bền vững:** Payment và confirmation outbox commit trong cùng transaction. Payment Service retry theo `eventId = paymentId`, không tạo Payment/Ticket thứ hai; worker tự khôi phục các outbox chưa hoàn tất sau restart. Lỗi mạng/không rõ kết quả giữ `pending`, còn rejection khóa ghế definitively được bồi hoàn qua một `payment_refunds` có `refund_idempotency_key = refund:<paymentId>`.
- **Internal callback signing:** Core yêu cầu `X-Internal-Api-Key` và HMAC-SHA256 của đúng raw body qua `X-Internal-Event-Id`, `X-Internal-Timestamp` (tolerance 300 giây) và `X-Internal-Signature`. Replay receipt và Core effects commit cùng transaction; cùng Event ID/payload được trả kết quả đã lưu, payload xung đột trả 409.
- **Credential boundary:** Internal callback chỉ trả `bookingId`, `status`, `ticketsIssued`, `confirmedBooking`; raw QR/manual credential không đi qua Payment Service và response internal luôn `no-store`.
- **Xác thực xử lý thanh toán:** Customer gửi Bearer JWT và chỉ được thanh toán booking thuộc về tài khoản. Payment xác minh chữ ký/token claim nhưng không đọc bảng user; Core đối chiếu live account, role, `email_verified` và `authorization_version` qua `/internal/v1/bookings/:id/payment-access`. Token cũ bị từ chối ngay cả khi role bị đổi rồi khôi phục. Guest gửi `X-Guest-Checkout-Token` nhận trong response tạo booking; token phải gắn đúng `bookingId`, scope `payment:process`, còn hạn và không chứa PII. `GET /api/v1/payments/:bookingId` chỉ cho Customer đã xác thực/sở hữu booking.
- **Tính lũy nghiệm:** Header `Idempotency-Key` là bắt buộc và có giá trị duy nhất. Gửi lại cùng key và cùng `bookingId`, `paymentMethod`, `simulateOutcome` sẽ nhận kết quả ban đầu; nếu payload khác, trả `409 IDEMPOTENCY_CONFLICT`.
- `paymentMethod` hiện chỉ chấp nhận `simulator_card`; simulator fail-closed và chỉ bật khi `PAYMENT_SIMULATOR_ENABLED=true` (hoặc cấu hình test tường minh). Production không fallback sang simulator. Kết quả giả lập `failed` vẫn trả `200` với `status: "failed"` sau khi Booking bị hủy và các ghế giữ được giải phóng.
- Payment Service áp dụng bounded per-process limiter 600 request/phút theo client IP cho `/api/v1/payments`; OPTIONS không tính quota, response giới hạn có `429 RATE_LIMITED`, `Retry-After` và `Cache-Control: no-store`.
- Confirmation outbox không suy luận thất bại từ timeout, lost response hoặc response không thể xác định. Từ attempt thứ 20, unknown outcome vẫn giữ `pending` để reconciliation bền vững và backoff 60 giây, đồng thời lưu `last_error`. Chỉ refund khi Core trả definitive rejection đã xác minh Booking không còn pending theo C-06 contract.
- **Quyền thanh toán:** Customer phải gửi JWT hợp lệ và là chủ booking. Guest phải gửi `X-Guest-Checkout-Token` nhận từ `POST /bookings`; token gắn `bookingId`, có hạn đến `holdExpiresAt` và được ký HMAC-SHA256 bằng secret dùng chung Core/Payment.
- **Guest recovery sau hết hạn capability:** Không kéo dài token thanh toán để truy vấn sau khi hold hết hạn. Nếu Booking đã confirmed, Guest dùng luồng D-06 OTP lookup/capability bền vững để lấy kết quả Ticket đã được ủy quyền; token checkout cũ không được biến thành quyền xem PII/payment history lâu dài.
- Guest có thể gửi lại cùng request với cùng `Idempotency-Key` để nhận lại kết quả ban đầu khi mạng lỗi; token phải còn hạn và đúng booking. `GET /payments/:bookingId` không cho truy cập công khai.
- **Bàn giao xác nhận:** Khi thanh toán `succeeded`, Payment Service gọi Core Service qua `PATCH /internal/v1/bookings/:id/payment-result`. Core Service xác minh booking và số tiền, chuyển booking `pending -> confirmed`, chuyển toàn bộ ghế đang giữ `held -> sold`, rồi gọi `issueTicketsForConfirmedBooking(trx, bookingId)` trong cùng transaction. Khi retry, trả lại các vé đã có, không phát hành trùng.
- Callback được xác thực bằng API key/HMAC raw-body và stable Event ID. Core
  không đọc bảng `payments`; payload đã ký là nguồn kết quả tin cậy, còn
  Booking/Seat/Ticket được đối chiếu và cập nhật trong transaction của Core.
- **Payload Role D:** Callback thành công trả thêm `confirmedBooking` theo schema dùng chung gồm `bookingId`, `referenceCode`, `status: confirmed`, `showtimeId`, `bookingSeatIds`. Các trường này được dựng từ DB trong transaction xác nhận, không tin dữ liệu client; `bookingSeatIds` không được trùng.

### 4.3. Hủy Vé (`POST /api/v1/bookings/:id/cancel`)

- **Customer:** Bắt buộc Bearer JWT; server phải xác minh `bookings.user_id` khớp `userId` trong token. OTP Guest không được dùng thay JWT cho booking thuộc Customer.
- **Guest:** Chỉ booking có `user_id IS NULL` mới được hủy bằng OTP. Gửi yêu cầu OTP qua `POST /api/v1/tickets/lookup/request` với `referenceCode` và email Guest đã lưu, nhận `lookupId`, rồi gửi đủ `{ "lookupId", "code" }` trực tiếp vào body hủy. Không dùng riêng referenceCode/email làm bằng chứng sở hữu và không gọi `/tickets/lookup/verify` trước khi hủy, vì endpoint đó tiêu thụ challenge. Challenge phải khớp booking và email Guest, chưa hết hạn; xác minh HMAC-SHA256 bằng so sánh constant-time. Challenge đã dùng chỉ được replay cho đúng cancellation intent đã bind, trong thời hạn gốc 10 phút. Sau khi hết hạn chỉ có thể xin challenge mới nếu booking vẫn `confirmed`; booking đã `cancelled` không được cấp OTP mới.
- Áp dụng cùng chính sách D-06: tối đa 5 lần thử/challenge; rate limit bền vững theo IP (25 lần/15 phút) và challenge (7 lần/15 phút), dùng khóa HMAC thay vì lưu IP/email thô. Mỗi OTP sai phải tăng `attempts` trong transaction riêng đã commit trước khi trả lỗi; không được rollback bộ đếm nếu transaction hủy hoặc refund sau đó thất bại. Challenge hợp lệ chỉ được tiêu thụ cùng lúc lưu cancellation intent.
- **Guest request body:**
  ```json
  { "lookupId": "uuid-from-otp-request", "code": "123456" }
  ```
- **Điều kiện tạo intent:** Booking đang `confirmed`, vé chưa check-in, và suất chiếu còn ít nhất 120 phút. Khôi phục intent đã tạo không áp dụng lại ngưỡng 120 phút.
- **Lock order:** Mọi luồng Cancellation và D-07 Check-in khóa Booking trước, sau đó khóa các Ticket liên quan theo thứ tự tăng dần `ticket.id`; phải đọc lại trạng thái Booking/Ticket sau khi lấy khóa. Không quyết định từ QR/status đọc trước lock.
- **Quy trình refund:** Trong transaction đầu, xác minh điều kiện hủy và lưu cancellation intent bền vững duy nhất cho booking/payment (cùng với việc tiêu thụ OTP hợp lệ); commit intent rồi mới gọi Payment Service ngoài transaction. Intent đang chờ phải chặn check-in và yêu cầu hủy trùng. Cần migration lưu intent/outbox trước khi triển khai endpoint; không giữ transaction DB mở trong lúc gọi mạng.
- Refund luôn dùng idempotency key ổn định `refund:<paymentId>`. Khi timeout/lỗi mạng, giữ intent ở trạng thái chờ và retry/reconcile cùng key; Payment Service phải trả lại kết quả refund trước đó thay vì hoàn tiền lần nữa. Nếu Payment đã `refunded` nhưng intent còn `refund_pending`, đồng bộ intent sang `refunded` theo `payments.refunded_at`; không gọi lại provider để tạo refund khác. Không đánh dấu Payment `refunded`, hủy Ticket/Booking hoặc giải phóng ghế trước khi Payment xác nhận refund.
- Khi refund đã xác nhận, transaction hoàn tất phải khóa lại Booking -> Tickets, kiểm tra lại cancellation intent và trạng thái vé, sau đó cùng một transaction cập nhật Booking `cancelled`, Ticket `cancelled`, Seat `sold -> available`, `completed_at` và intent `completed`. Trong khi chờ, trả `202 refund_pending`; khi hoàn tất trả `200`.
  Trong implementation C-10, Payment Service đã commit `payments.status = refunded`
  trước khi internal refund trả phản hồi xác nhận; Core chỉ cập nhật tài nguyên Core-owned
  (Booking/Ticket/Seat/cancellation intent) trong transaction hoàn tất.
- Chỉ đánh dấu intent `failed` sau khi provider xác nhận dứt khoát không có refund. Trả `422 REFUND_FAILED`, giữ Booking `confirmed`, Payment `succeeded` và Ticket `valid`; check-in được mở lại. `failed` là terminal và không được tự động hoàn tiền lại sau khi check-in có thể diễn ra.
- **Response `202 Accepted`:**
  ```json
  { "data": { "bookingId": "8f12a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b", "cancellationStatus": "refund_pending" } }
  ```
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
- **Lỗi:** `400 VALIDATION_ERROR` hoặc `INVALID_OR_EXPIRED_CODE`; `401 UNAUTHORIZED` cho JWT thiếu/không hợp lệ; `404 BOOKING_NOT_FOUND` (cũng cho booking không thuộc người gọi, thay `403 INVALID_BOOKING_ACCESS` từ #158); `409 ALREADY_CANCELLED`, `TICKET_ALREADY_CHECKED_IN`, `CANCELLATION_IN_PROGRESS` hoặc `CANCELLATION_PAYMENT_MISMATCH`; `422 CANCELLATION_TOO_CLOSE` hoặc `REFUND_FAILED`; `429 RATE_LIMITED`; `503 CANCELLATION_UNAVAILABLE` nếu không lưu được intent. Mọi lỗi OTP/limit dùng thông điệp không tiết lộ booking tồn tại.
- Verified D-06 lookup trả `booking.bookingId` chỉ sau OTP hợp lệ; Guest detail dùng ID này
  để yêu cầu một OTP hủy mới. OTP dùng để xem vé đã tiêu thụ không được tái sử dụng.

### 4.4. Quét QR Soát Vé (`POST /api/v1/tickets/check-in`)


- **Header:** `Authorization: Bearer <ACCESS_TOKEN>`; Staff/Manager only.
- **Request:** exactly one of `{"qrCode":"ctk_v1_..."}` or `{"ticketCode":"ctm_v1_<32 lowercase hex>"}`. Ticket UUID is not a credential. Legacy tickets retain QR validity until rotation; verified lookup issues a new QR and manual code together. Optional `cinemaId` must match actual ticket cinema and cannot authorize access.
- **Authorization:** verify JWT, current user role/email verification, and live `staff_assignments`; a non-null JWT cinema claim further limits scope. Never trust client role, staff ID or cinema ID.
- **Atomic processing:** lock Booking then Ticket; revalidate the selected credential hash after lock; confirmed Booking + valid Ticket only; lock the Showtime row for shared read and allow only `on_sale`, `started`, `completed`. Update `valid -> used`, set `checked_in_at`, insert successful `ticket_checkins` audit with authenticated staff ID in same transaction. Cancellation (Role C) must follow same lock order and reject used tickets.
- **Cancellation guard:** Under the Booking/Ticket locks and after authorization, call `assertBookingAllowsCheckin(trx, booking.id)`. Durable intent statuses `preparing`, `refund_pending` and `refunded` block check-in with `409 CANCELLATION_IN_PROGRESS`; definitive `failed` does not block; `completed` is rejected through cancelled Booking/Ticket state. Do not call this guard in D-06 QR lookup/rotation. Integration tests must cover the API and concurrent intent creation versus check-in.
- **200 response:** `{ "data": { "ticketId": "<uuid>", "status": "used", "showtimeId": "<uuid>", "cinemaId": "<uuid>", "seatLabel": "A1", "movieTitle": "Mai", "roomName": "Room 1", "startsAt": "<ISO timestamp>", "checkedInAt": "<ISO timestamp>", "staffEmail": "staff@example.test" } }`.
- **Errors:** 400 `VALIDATION_ERROR` / `INVALID_JSON`; 413 `PAYLOAD_TOO_LARGE` (JSON body vượt giới hạn 100 KiB); 401 `UNAUTHORIZED`; 403 `FORBIDDEN_ROLE` / `FORBIDDEN_CINEMA_SCOPE`; 404 `TICKET_NOT_FOUND`; 409 `TICKET_ALREADY_CHECKED_IN` / `TICKET_NOT_VALID` / `SHOWTIME_NOT_ELIGIBLE` / `CANCELLATION_IN_PROGRESS`; 503 `AUTH_NOT_CONFIGURED` / `DATABASE_UNAVAILABLE` if Auth/database unavailable; 500 `INTERNAL_SERVER_ERROR` for unexpected check-in errors. No state changes for rejected requests. No raw QR/manual credential in logs or check-in response.
- **Audience:** `GET /api/v1/showtimes/:id/attendees?page=1&limit=20` returns `{ data: [{seatLabel, status, checkedInAt}], pagination: {page, limit, total, totalPages} }`. Authorize the showtime's cinema first. Do not return customer PII, booking code, ticket code or QR.
- **Showtime selector:** `GET /api/v1/check-in/showtimes?page=1&limit=20` returns `{ data: [{id, cinemaName, roomName, movieTitle, startsAt, status}], pagination }`, scoped to current assignments and statuses `on_sale | started | completed`. Draft/cancelled showtimes cannot be checked in. Direct audience lookup remains cinema-scoped for historical reporting; listing does not grant check-in permission. Limit 1–100 on both list APIs. All D-07 responses use `Cache-Control: no-store`. The cache policy is applied before JSON parsing; malformed JSON returns 400 and oversized JSON returns 413 before authentication, without logging raw credentials, headers or request bodies. Valid JSON requests still require authentication and authorization.
- Further integration and QA: [D-07 documentation](d07-staff-checkin.md).

### D-09 internal request correlation (V4 candidate)

Payment sends a locally generated `X-Request-Id` and optional `X-Internal-Request-Id-Proof` bound by HMAC to the already signed internal envelope. Core retains a separate server-generated response ID; on valid API key, envelope and correlation proof, it records the verified upstream ID as `parentReqId`. Invalid or absent proof does not alter business authentication or replay semantics. See `docs/d09-security.md` for the exact metadata contract. Payment limits may also return 503 when the D-09 limiter is full, with Retry-After. Internal and public parser errors use 415 as applicable.


### D-12 Phase 1 — service authentication

See [D-12 service authentication](d12-service-auth.md) for the additive Ed25519 header and scope matrix. Existing API key, HMAC, event IDs and refund Idempotency-Key remain mandatory where previously required.

### C08 restricted Payment history (D12 candidate, cross-role review required)
POST /internal/v1/payments/booking-history, Core → Payment, scope payment:booking-history. API key, Ed25519 TTL <=60s, raw-body HMAC +/-300s and authenticated request correlation required. Strict request {bookingIds: UUID[1..100]} unique lowercase; Core derives IDs only after user/cinema authorization and pagination. Response {data:[{bookingId,payment:{status,confirmationStatus}|null}]} in input order, one row per ID. Latest payment order created_at DESC, id DESC; no amounts, provider refs, user identifiers or credentials. Bounded read-only operation; replay inside the freshness window is a new read, no persistent mutation receipt. Restricted runtime fails closed 503 on missing/invalid response or outage, no direct SQL fallback. Legacy unrestricted profile retains existing query until reviewed cutover; no public success DTO changes.

### D11 Auth Notification contract — Role A/D alignment
- Existing verification DTO unchanged; required UUIDv4 event ID is the header, never a duplicate body property. Registration/Staff uses committed token ID and actual expiry, network outside transaction.
- `POST /internal/v1/notifications/send-password-reset`, scope `notification:password-reset`: strict `{email,resetToken,expiresAt}`, canonical 32-byte base64url (43 chars), <=1805s remaining; Notification builds /reset-password#token= from trusted FRONTEND_ORIGIN (HTTPS in production, HTTP loopback only in dev). Missing origin returns 503. Adapter `sendPasswordReset({email,token,expiresAt,eventId},{requestId})`.
- `POST /internal/v1/notifications/send-account-exists`, scope `notification:account-exists`: strict `{email}`. Adapter `sendAccountExistsNotice({email,eventId},{requestId})`. Core owns quota and stable UUID per admitted slot, not email-derived raw identifiers.
- Same API key + HMAC + Ed25519 + UUID receipt/correlation rules. 202 only SMTP acceptance / exact replay of sent; 409 conflict including retired-key receipts; 503 unknown, never automatic SMTP resend. No plaintext token/OTP in receipt or logs. Receiver/client tested independently; Role A caller remains separate under #158/#163/#167.
