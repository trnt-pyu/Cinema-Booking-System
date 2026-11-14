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

## 4. Mục Tiêu Độ Phủ (Code Coverage Target)

- **Coverage mục tiêu:** $\ge 60\%$ cho toàn bộ các module backend API.
- **Bằng chứng kiểm thử:** Toàn bộ kết quả test và log báo cáo phải được sinh ra từ các lần chạy thực tế trên GitHub Actions CI và lưu trữ tại `docs/evidence/`.
