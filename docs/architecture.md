# Architecture – Kiến Trúc Hệ Thống Cinema Booking (S-02)

> **S08 · #177** Core quản lý hồ sơ cá nhân, danh mục, quyền đọc booking và số liệu báo cáo theo rạp. Portal truy vấn API theo phiên và phạm vi được cấp. Payment Simulator và Notification tiếp tục nhận yêu cầu theo hợp đồng dịch vụ hiện có. Lịch sử không liên kết khách vãng lai theo email.

Hệ thống Cinema Ticket Booking System được thiết kế theo kiến trúc **Service-Oriented Architecture (SOA)** gồm **3 dịch vụ Express độc lập** kết hợp với **Single Page Application (React 19)** và cơ sở dữ liệu **PostgreSQL 17**.

---

## 1. Sơ Đồ Kiến Trúc Tổng Thể

```mermaid
flowchart TD
    subgraph Client["Trình duyệt (Client)"]
        Browser["React 19 SPA (Vite)<br/>Port: 5173"]
    end

    subgraph Gateway["Vite Dev Proxy / Reverse Proxy"]
        Proxy["Proxy Layer<br/>/api/v1/*"]
    end

    subgraph Services["3 Dịch Vụ Express 5 (SOA)"]
        Core["Core Service (Port 3000)<br/>- Auth & RBAC (Role A)<br/>- Cinema, Room, Seats (Role A)<br/>- Movie & Showtime (Role B)<br/>- Booking & Seat Hold (Role C)<br/>- Ticket, QR & Check-in (Role D)"]
        Payment["Payment Service (Port 3001)<br/>- Payment Simulator (Role C)<br/>- Idempotency-Key Engine<br/>- Refund Processing"]
        Notification["Notification Service (Port 3002)<br/>- Email Verification (Role D)<br/>- Ticket QR Delivery (Role D)<br/>- Booking Cancellation Alert"]
    end

    subgraph Storage["Cơ Sở Dữ Liệu"]
        DB[("PostgreSQL 17<br/>Port: 5433<br/>cinema_dev")]
    end

    Browser -->|/api/v1/*| Proxy
    Proxy -->|/api/v1/auth, movies, showtimes, bookings, tickets| Core
    Proxy -->|/api/v1/payments| Payment

    Core <-->|/internal/v1/*<br/>Header: X-Internal-Api-Key| Payment
    Core -->|/internal/v1/notifications/*<br/>Header: X-Internal-Api-Key| Notification

    Core -->|Knex Pool| DB
    Payment -->|Knex Pool (payments table)| DB
```

---

## 2. Phân Ranh Giới 3 Dịch Vụ Express (ADR-005)

### 2.1. `core-service` (Port: 3000)
- **Công nghệ:** Node.js 22 LTS, Express 5, Knex 3.
- **Phạm vi sở hữu:**
  - **Role A:** Quản lý Người dùng (`users`), xác thực JWT, phân quyền RBAC và kiểm tra phạm vi cụm rạp (`cinemas`, `rooms`, `seats`).
  - **Role B:** Quản lý danh mục Phim (`movies`), Lịch chiếu (`showtimes`), Bảng giá vé (`prices`) và công cụ kiểm tra xung đột trùng lịch phòng.
  - **Role C:** Quản lý Đặt chỗ (`bookings`, `booking_seats`, `booking_items`, `products`), cơ chế giữ ghế nguyên tử (`showtime_seats`, khóa 10 phút).
  - **Role D:** Quản lý Vé điện tử, mã QR và Soát vé (`tickets`, `ticket_checkins`).
- **Lý do giữ module `ticket` tại Core Service:**
  Bảng `tickets` phụ thuộc chặt chẽ vào các Foreign Key (`booking_id`, `booking_seat_id`, `showtime_id`) và gắn liền với quy trình Staff Check-in tại cụm rạp thuộc phạm vi RBAC của Role A. Do đó, việc duy trì tại `core-service` đảm bảo tính toàn vẹn khóa ngoại và hiệu năng giao dịch.

### 2.2. `payment-service` (Port: 3001 - Phụ trách: Role C)
- **Công nghệ:** Node.js 22 LTS, Express 5.
- **Phạm vi sở hữu:**
  - Xử lý bảng `payments`.
  - Cung cấp Payment Simulator (giả lập thanh toán thẻ, ví điện tử, mã QR ngân hàng).
  - Kiểm soát trùng lặp giao dịch bằng header `Idempotency-Key`.
  - Xử lý nghiệp vụ hoàn tiền (`refund`) khi khách hủy vé hợp lệ trước giờ chiếu $\ge$ 120 phút.

### 2.3. `notification-service` (Port: 3002 - Phụ trách: Role D)
- **Công nghệ:** Node.js 22 LTS, Express 5, Nodemailer / Email Provider API.
- **Phạm vi sở hữu:**
  - Gửi email kích hoạt tài khoản và xác thực email đăng ký.
  - Gửi email xác nhận đặt vé thành công kèm mã vé điện tử QR (dạng file đính kèm hoặc inline base64).
  - Gửi email thông báo hủy vé và hoàn tiền cho khách hàng.

---

## 3. Giao Tiếp Và Luồng Dữ Liệu Tích Hợp (End-to-End Flow)

### 3.1. Nguyên Tắc Giao Tiếp
1. **Public APIs (`/api/v1/*`):** Dành cho Frontend gọi qua Vite Dev Proxy (hoặc Nginx Reverse Proxy ở production).
   - `/api/v1/auth/*`, `/api/v1/cinemas/*`, `/api/v1/movies/*`, `/api/v1/showtimes/*`, `/api/v1/bookings/*`, `/api/v1/tickets/*` $\rightarrow$ Chuyển tiếp tới `core-service:3000`.
   - `/api/v1/payments/*` $\rightarrow$ Chuyển tiếp tới `payment-service:3001`.
2. **Internal APIs (`/internal/v1/*`):** Giao tiếp trực tiếp giữa các service nội bộ trong mạng Docker / private network.
   - Bắt buộc xác thực bằng HTTP Header: `X-Internal-Api-Key: <INTERNAL_SERVICE_SECRET>`.
   - Ngăn chặn triệt để việc Client bên ngoài gọi trực tiếp vào các endpoint nội bộ này.

### 3.2. Luồng Nghiệp Vụ Chuẩn (Booking $\rightarrow$ Payment $\rightarrow$ Ticket $\rightarrow$ Email)

```mermaid
sequenceDiagram
    autonumber
    actor Client as Khách hàng (Frontend)
    participant Core as core-service (3000)
    participant Payment as payment-service (3001)
    participant Notif as notification-service (3002)

    Client->>Core: POST /api/v1/bookings (chọn showtime, seats, combo)
    Note over Core: DB Transaction: Giữ ghế nguyên tử (10 phút)<br/>Tạo Booking status = pending
    Core-->>Client: 201 Created (bookingId, totalAmount, holdExpiresAt)

    Client->>Payment: POST /api/v1/payments/process (Idempotency-Key, bookingId, method)
    Note over Payment: Kiểm tra Idempotency<br/>Mô phỏng xử lý thanh toán

    alt Thanh toán Thành công (succeeded)
        Payment->>Core: PATCH /internal/v1/bookings/:id/payment-result<br/>(Header: X-Internal-Api-Key, status: succeeded, paymentId)
        Note over Core: DB Transaction:<br/>1. Đổi Booking status = confirmed<br/>2. Đổi showtime_seats = sold<br/>3. Sinh bản ghi tickets & mã QR an toàn
        Core-->>Payment: 200 OK (confirmed)
        Payment-->>Client: 200 OK (payment succeeded, booking confirmed)

        Core->>Notif: POST /internal/v1/notifications/send-ticket<br/>(Header: X-Internal-Api-Key, email, tickets, qrCode)
        Note over Notif: Render mẫu email vé & gửi SMTP
        Notif-->>Core: 202 Accepted
    else Thanh toán Thất bại (failed) / Hết hạn
        Payment->>Core: PATCH /internal/v1/bookings/:id/payment-result<br/>(Header: X-Internal-Api-Key, status: failed)
        Note over Core: DB Transaction:<br/>1. Đổi Booking status = cancelled<br/>2. Giải phóng showtime_seats -> available
        Core-->>Payment: 200 OK (released)
        Payment-->>Client: 200 OK (payment failed, seats released)
    end
```

---

## 4. Cấu Trúc Frontend & Layouts Dùng Chung (Role B - Issue B-02)

Frontend được xây dựng bằng **React 19 SPA** với **React Router 8** và **Tailwind CSS 4**:

- **`PublicLayout` (`frontend/src/layouts/PublicLayout.jsx`):**
  - Khung giao diện công khai dành cho Guest và Customer (Trang chủ, Phim, Cụm Rạp, Đặt vé demo, Tra cứu vé).
  - Responsive tối ưu cho mobile-first từ 360px (drawer menu) đến desktop 1280px.
- **`DashboardLayout` (`frontend/src/layouts/DashboardLayout.jsx`):**
  - Khung quản trị phân quyền cho Admin, Cinema Manager và Staff.
  - Tích hợp **Role Switcher** mô phỏng phân quyền nhanh phục vụ kiểm thử.
  - Phân nhóm menu theo 4 Role:
    - Quản trị Cụm Rạp & Phòng (Role A)
    - Phim, Lịch chiếu & Báo cáo doanh thu (Role B)
    - Đơn vé & Giao dịch thanh toán (Role C)
    - Soát vé Check-in & Giám sát hệ thống (Role D)
- **Định tuyến tập trung:** File `frontend/src/app/router.jsx` chuẩn hóa toàn bộ subroutes cho cả 4 Role dễ dàng tích hợp trang tính năng.

### 4.1. Booking, Checkout và Payment (Role C - Issue C-07)

- `BookingFlowPage` dùng TanStack Query cho seat availability/products và `useReducer` cho các bước `seat -> checkout -> payment -> result`.
- Khách Guest dùng React Hook Form + Zod; Customer bỏ qua trường Guest và xác thực bằng Bearer JWT.
- Sơ đồ ghế dùng chung được refresh 30 giây/lần khi tab foreground; chỉ `409 SEAT_ALREADY_HELD` mới làm mới trạng thái ghế và xóa lựa chọn.
- Booking Customer đang `pending` được khôi phục an toàn bằng metadata/idempotency key trong `sessionStorage`; Guest checkout token và thông tin liên hệ không được persist, nên Guest phải bắt đầu lại sau reload.
- Màn kết quả chỉ hiển thị thành công khi Payment C-06 trả `succeeded` và `confirmationStatus = completed`; trạng thái `pending` vẫn được thể hiện là đang xác nhận.
- Kiến trúc, ảnh responsive và giải thích luồng được bàn giao tại [`booking-payment-ui.md`](./booking-payment-ui.md).

---

## 5. Môi Trường Triển Khai & Cổng Mạng (Network & Ports)

| Service | Môi trường Local Dev | Môi trường Docker Compose | Trách nhiệm chính |
|---|---|---|---|
| `frontend` | `http://localhost:5173` | `http://frontend:5173` | Giao diện SPA (Role A/B/C/D) |
| `core-service` | `http://localhost:3000` | `http://core-service:3000` | Lõi hệ thống, Auth, Phim, Đặt vé, Vé QR |
| `payment-service`| `http://localhost:3001` | `http://payment-service:3001`| Thanh toán giả lập & Idempotency (Role C) |
| `notification-service` | `http://localhost:3002` | `http://notification-service:3002` | Dịch vụ gửi email & thông báo (Role D) |
| `db` (PostgreSQL 17)| `localhost:5433` | `db:5432` | CSDL dùng chung với phân vùng sở hữu rõ ràng |

---

## 6. Xác Thực & Phân Quyền (Role A – A-04)

- **Access token:** JWT HS256 ký/xác minh bằng `jose`, thời hạn 15 phút. Backend kiểm tra chữ ký, thuật toán (`algorithms: ['HS256']`), `iss`, `aud` và `exp`. Claim issuer/audience cấu hình qua `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` (mặc định `cinema-booking` / `cinema-booking-api`); secret qua `AUTH_JWT_SECRET`, không hardcode.
- **Middleware dùng chung:** `backend/src/middleware/auth.middleware.js` cung cấp `authenticate` (gắn `req.user = { userId, role, cinemaId }`) và `requireRole(...)`; các module Role B/C/D dùng lại, không tự đọc header giả mạo (`x-user-role`, `x-cinema-id`).
- **Refresh rotation + phát hiện sử dụng lại:** refresh token lưu dạng băm SHA-256 trong `refresh_sessions`. Khi đổi, phiên cũ bị thu hồi và nối sang phiên mới (`replaced_by_session_id`). Nếu một token đã thu hồi bị dùng lại, chỉ các phiên kế thừa trong cùng chuỗi rotation bị thu hồi và trả `401`; các đăng nhập độc lập khác của người dùng giữ nguyên.
- **Logout:** thu hồi phiên theo refresh token.
- **Còn lại (follow-up):** chuyển refresh token sang cookie `HttpOnly`/`Secure`/`SameSite=Strict` + CSRF/Origin theo requirements §7.1 cần phối hợp frontend (A-06); hiện refresh token đi trong body để tương thích ngược.
Chi tiết kiến trúc frontend: [frontend-architecture.md](frontend-architecture.md)

Trang chia sẻ phim công khai được Express dựng riêng bằng HTML phía máy chủ. [Thiết kế trang chia sẻ phim](share-page.md).

## D-09 — integrated security layer (V4 candidate)

Core and Payment use shared Pino metadata allowlists, exact-origin CORS, Helmet and bounded per-process IP quotas. Core mounts C-06 signed callback routes before its JSON parser. Each HTTP request retains a server-generated local ID. Payment sends its generated request ID with an optional domain-separated HMAC proof bound to the existing signed envelope; Core logs `parentReqId` only after API-key, envelope and proof verification. This metadata does not change replay or business authorization. SMTP notification functions are local modules; a separate Notification HTTP receiver is not mounted in this baseline. Final QA and review are pending.
