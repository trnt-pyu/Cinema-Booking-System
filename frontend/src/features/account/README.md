# Booking của khách hàng

Hiển thị lịch sử, chi tiết và thao tác hủy booking cho khách hàng đã đăng nhập.

## Tuyến

Theo `frontend/src/app/router.jsx`, `/account/bookings` và `/account/bookings/:referenceCode` yêu cầu role `customer` qua `ProtectedRoute`.

## Tệp chính

- `BookingHistoryPage.jsx`: danh sách, lọc trạng thái và phân trang theo URL.
- `BookingDetailPage.jsx`: chi tiết, xác nhận hủy và làm mới dữ liệu.
- `booking.api.js`: đọc danh sách/chi tiết và kiểm tra cấu trúc danh sách.
- `normalizeBooking.js`: chuẩn hóa dữ liệu và trạng thái hiển thị.
- `BookingSummary.jsx`, `LoginPrompt.jsx`: tóm tắt và lời nhắc đăng nhập.

## API

Prefix mặc định `/api/v1`:

- GET `/bookings/me?page=...&limit=...&status=...` (status tùy chọn) và GET `/bookings/:referenceCode` qua `booking.api.js`.
- POST `/bookings/:bookingId/cancel` qua `../booking/booking.api.js`.

## Test và giới hạn

`booking.api.test.js` và `BookingPages.test.jsx` kiểm tra client và các trang. Danh sách yêu cầu `data` là mảng; phân trang chỉ hiển thị khi metadata hợp lệ. Nút hủy phụ thuộc trạng thái booking và kết quả từ server; phản hồi hoàn tiền đang chờ không được coi là đã hoàn tất. Kết quả lần rà: `docs/evidence/S-06/role-a/frontend-tests.txt`.
