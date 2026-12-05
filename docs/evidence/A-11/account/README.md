# A-11: bằng chứng trang "Vé của tôi"

Ngày chạy: 2026-12-06. Chrome thật (headless) + Vite dev + backend Core + PostgreSQL 17 trên máy local, trên nhánh đã gộp `main` `b0d033c`. Đăng nhập bằng Customer thật (đã xác minh email, chèn bằng SQL vì môi trường không có SMTP).

## Giới hạn quan trọng
Backend chưa có `GET /api/v1/bookings/me` và `GET /api/v1/bookings/:referenceCode` trả dữ liệu đặt vé của khách (C-08). Vì vậy **dữ liệu đặt vé trong lần chạy này là dữ liệu giả, chặn ở tầng trình duyệt bằng `page.route`**; đăng nhập, khôi phục phiên, route guard và `/users/me` là thật. Kết quả này chứng minh giao diện, không chứng minh tích hợp với API đặt vé thật.

## Kết quả: 17/17 kiểm tra đạt ([e2e-log.txt](e2e-log.txt))
- Menu desktop có "Vé của tôi" cho Customer; trang hồ sơ có "Lịch sử đặt vé".
- Danh sách 3 đơn, chỉ đơn `confirmed` có kiểu thành công; đơn `pending` và `cancelled` không.
- Tiêu đề chứa `<img onerror>` hiển thị là chữ thường, không có hộp thoại; tiêu đề dài không có khoảng trắng không gây cuộn ngang ở 360px (360/360).
- Phím Tab đi qua bộ lọc, 3 liên kết "Xem chi tiết" và nút "Sau".
- Lọc gửi `status=pending`; "Sau" gửi `page=2` kèm `status`; mở chi tiết rồi quay lại giữ `page=2&status=pending`.
- Chi tiết đơn `pending` không có kiểu thành công; mục "Vé điện tử" ghi "Chưa khả dụng", không có ảnh/canvas/nút hủy; `refund_pending` hiện ghi chú hoàn tiền và không xanh; mã không tồn tại hiện thông báo chung.
- `sessionStorage` chỉ có UUID tài khoản, `localStorage` rỗng; tải lại `/account/bookings` giữ phiên; Guest bị chuyển về `/login`.

Ảnh: [list-360.png](list-360.png).

## Chưa kiểm tra
Dữ liệu đặt vé thật (chờ C-08), ownership khi Customer B mở mã của Customer A (do backend thực thi), Firefox/Safari, trình đọc màn hình, staging/HTTPS, ảnh chi tiết ở 768/1280px.
