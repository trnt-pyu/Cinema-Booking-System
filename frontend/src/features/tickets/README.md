# Tra cứu vé

Yêu cầu và xác minh OTP để xem vé, QR và mã thủ công; trang chi tiết cũng hỗ trợ yêu cầu hủy của khách.

## Tuyến

Theo `frontend/src/app/router.jsx`: `/tickets` và `/tickets/detail`. Nếu chưa có kết quả xác minh trong context, trang chi tiết chuyển về `/tickets`.

## Tệp chính

- `TicketLookupPage.jsx`: nhập thông tin, yêu cầu và xác minh OTP.
- `ticket.api.js`: POST tra cứu, ánh xạ lỗi và dùng `no-store`.
- `TicketSession.jsx`: context giữ kết quả xác minh trong bộ nhớ React.
- `TicketDetailPage.jsx`: hiển thị vé, xóa khỏi màn hình và hủy booking của khách.
- `TicketPlaceholder.jsx`: placeholder không được router hiện tại sử dụng.

## API

Prefix mặc định `/api/v1`: POST `/tickets/lookup/request` và `/tickets/lookup/verify` qua `ticket.api.js`; POST `/bookings/:bookingId/cancel` qua `../booking/booking.api.js`. Trang chi tiết yêu cầu OTP tra cứu mới trước khi gửi yêu cầu hủy.

## Test và giới hạn

`ticket.api.test.js`, `ticket.ui.test.jsx`, `ticket.routes.test.jsx`, `TicketDetailPage.test.jsx`. Kết quả xác minh chỉ ở bộ nhớ React nên mất khi tải lại trang. UI chỉ đề nghị hủy khi các vé hợp lệ và suất còn ít nhất 120 phút; server vẫn quyết định kết quả. Xem `docs/evidence/S-06/role-a/frontend-tests.txt` cho lần chạy này.
