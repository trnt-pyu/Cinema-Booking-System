# Requirements – Phạm vi D1–D4

## Product (đề bài)

Cinema Ticket Booking System: ứng dụng web SPA React với REST API Node.js, PostgreSQL, hệ thống quản trị rạp và đặt vé cho người dùng Việt Nam.

5 roles: Guest (không cần login), Customer, Staff, Manager, Admin.

Các luồng triển khai **sau Foundation**:

1. Admin tạo cụm rạp/phòng/ghế, phim, giá, suất chiếu.
2. Customer đăng ký/xác thực email/đăng nhập và xem lịch sử.
3. Customer tìm kiếm phim, đặt ghế, thanh toán, nhận vé.
4. Guest đặt vé không tài khoản, tra cứu mã đặt chỗ.
5. Staff check-in; Manager vận hành suất chiếu và xem báo cáo đúng phạm vi rạp.

Yêu cầu phi chức năng gồm: auth/RBAC/JWT/refresh, bảo vệ dữ liệu, OpenAPI, testing, responsive 360/768/1280, performance, Docker Compose, cloud deployment, báo cáo và demo.

## Definition of Done riêng cho Foundation

- GitHub repo + branch/PR convention và task tracking.
- Frontend React 19 + React Router 8 + TanStack Query khởi động được.
- Backend Express 5 có `/health` và `/ready`.
- PostgreSQL 17 đã có schema nền + seed demo.
- Role A/B/C có thư mục module, API 501 stub và UI mock.
- Role D có Docker, CI, contract ticket và test bước đầu.
- Các phụ thuộc giao diện/backend và quyền sở hữu code đã được ghi tài liệu.

Không được đánh dấu các yêu cầu nghiệp vụ là "đã làm" trong D1–D4.
