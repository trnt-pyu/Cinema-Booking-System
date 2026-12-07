# A-12: kiểm tra giao diện trên Chrome thật

Ngày chạy: 2026-12-06. Chrome thật (headless) + Vite dev + backend Core + PostgreSQL 17 với dữ liệu seed, trên nhánh này (đã gộp `main` `b0d033c`). Tài khoản admin thử được chèn bằng SQL (seed không có admin). Nhánh này chưa có phần khôi phục phiên của #124, nên script chuyển trang bằng điều hướng trong SPA thay vì tải lại trang.

## Kết quả: 27/27 kiểm tra đạt ([e2e-log.txt](e2e-log.txt))
- **Loader `/cinemas`:** truy cập trực tiếp chỉ gửi đúng một request danh sách (loader và trang dùng chung cache); tham số `page` sai vẫn hiển thị danh sách.
- **Xác nhận xóa:** hộp thoại nêu tên rạp và cảnh báo không thể hoàn tác; Hủy không gửi DELETE, giữ nguyên dòng và trả focus về nút Xóa; Xác nhận gửi đúng một DELETE, dòng biến mất.
- **Cache công khai và quản trị:** rạp mới tạo ở trang quản trị hiện ở `/cinemas`; sau khi xóa ở trang quản trị, `/cinemas` không còn hiện rạp đã xóa.
- **Tràn ngang:** không có cuộn ngang ở 360, 768 và 1280px cho `/login`, `/register`, `/cinemas`, `/movies`, `/profile`, `/admin/cinemas`.

Ảnh: [ui-cinemas-360.png](ui-cinemas-360.png), [ui-admincinemas-360.png](ui-admincinemas-360.png), [ui-admincinemas-1280.png](ui-admincinemas-1280.png).

## Chưa kiểm tra
Trang xóa phòng và thay sơ đồ ghế trên trình duyệt thật (chỉ có test jsdom), trình đọc màn hình, đo contrast, Firefox/Safari, staging, các trang của Role B/C ngoài `/movies`, admin desktop ngoài `/admin/cinemas`.
