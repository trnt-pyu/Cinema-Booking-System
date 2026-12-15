# Evidence responsive issue #117

Ngày chạy: 2026-12-13, lần cuối chạy `e2e-117-responsive.mjs` **nguyên bản** (không chỉnh sửa khi chạy) trên mã giao diện là `main` `b63ed9a` (đã gồm #161) cộng đúng sửa liên kết quay lại trong PR này. Từ `b63ed9a` đến `main` `7a00a8e`, `frontend/src/features/account/` không đổi (chỉ `movies/` và `admin/` đổi qua #173), nên History, Detail và dialog hủy được đo trên cùng mã; chưa chạy lại trên `7a00a8e`. Vite của worktree đó ở `localhost:5173`, Core `3010`, Payment `3011` và PostgreSQL thật; không xác nhận commit của các service. Fixture customer có sẵn; mỗi viewport dùng context mới, timezone trình duyệt UTC.

**Cập nhật 2026-12-15 (rebase lên `main` `3ba43d4`): toàn bộ số liệu và ảnh dưới đây đo trước PR #178 (S-08), không chỉ History.** PR #178 đã đổi: `BookingHistoryPage.jsx` (poster, tên phim, nút "Sao chép" mã đặt vé), `BookingSummary.jsx`, `normalizeBooking.js`, `frontend/src/layouts/PublicLayout.jsx` (header/footer của mọi trang công khai, gồm Detail và dialog hủy) và `<title>` trong `frontend/index.html` ("CineNova – Đặt vé xem phim"). Vì vậy cả 51 phép đo, `e2e-117-responsive-log.json` (ghi `<title>` cũ) và cả 9 ảnh PNG (hiện vỏ trang cũ) đều **chưa được chạy lại** trên `3ba43d4`; không coi bảng là kết quả của giao diện hiện tại. Sau khi rebase, `npx vitest run src/features/account` đạt 75/75 (gồm test liên kết quay lại), nhưng test đơn vị không thay thế phép đo viewport. Cần chạy lại `e2e-117-responsive.mjs` trên stack đầy đủ (Core, Payment, PostgreSQL, Vite) và thay log cùng 9 ảnh trước khi dùng làm nghiệm thu #117. Nguồn đối chiếu hiện tại: job B11 live-backend trong CI đo Booking History và Booking Detail ở 360, 768 và 1280px, nhưng không thay thế dialog hủy và các kiểm tra riêng của script này.

**Giới hạn đã biết của script (chưa sửa; sẽ sửa cùng lần chạy lại để log khớp với script):**
- Cần fixture có sẵn: customer synthetic và một booking mã `E2E-`; script lấy booking đầu tiên trong danh sách và đoán số tiền 90.000 VND cố định (`detail: Intl VND`), chưa lấy từ phản hồi API.
- Chưa kiểm tra số lượng phép đo mong đợi mỗi viewport; nếu thiếu một phép đo thì log vẫn có thể báo thành công.
- Phép đo kích thước mục tiêu chỉ chọn `a, button, input`; chưa gồm `select` (bộ lọc trạng thái ở History) và các điều khiển khác.
- Kiểm tra bàn phím chỉ kiểm tra focus đi tiếp, Escape trả focus và outline tính toán; chưa kiểm tra Shift+Tab, kích hoạt bằng Enter/Space và focus không bị che. Ảnh Detail chụp trước khi cuộn về đầu trang nên header dính che một phần nội dung (thấy ở `117-detail-360.png`).
- `BASE` và tài khoản synthetic đang gán cứng trong script, chưa đọc từ biến môi trường.

Ghi chú vận hành: bước kiểm tra trả focus sau Escape chờ tối đa 2 giây vì dialog trả focus sau hiệu ứng đóng (đọc ngay trong cùng tick thì sai ở 768 và 1280). Chạy lặp nhiều lần liên tiếp có thể gặp 429 ở đăng nhập do hạn mức đăng nhập của Core (15 phút); khi đó khởi động lại Core local rồi chạy lại.

| Kiểm tra | 360×740 | 768×1024 | 1280×800 |
|---|---|---|---|
| History: không tràn ngang | PASS | PASS | PASS |
| History: title và h1 | PASS | PASS | PASS |
| History: target ≥ 24×24 px | PASS | PASS | PASS |
| Detail: không tràn ngang | PASS | PASS | PASS |
| Detail: title và h1 | PASS | PASS | PASS |
| Detail: target ≥ 24×24 px | PASS | PASS | PASS |
| Detail: Intl VND | PASS | PASS | PASS |
| Detail: giờ theo API, Asia/Ho_Chi_Minh | PASS | PASS | PASS |
| Tab tới nút Hủy đặt vé | PASS | PASS | PASS |
| Focus nhìn thấy theo computed style | PASS | PASS | PASS |
| Dialog: không tràn ngang | PASS | PASS | PASS |
| Dialog: target ≥ 24×24 px | PASS | PASS | PASS |
| Dialog nằm trong viewport, nút hiển thị | PASS | PASS | PASS |
| Dialog có tên truy cập | PASS | PASS | PASS |
| Focus trong dialog và Tab xoay vòng | PASS | PASS | PASS |
| Escape đóng dialog và trả focus | PASS | PASS | PASS |
| Không có POST /cancel | PASS | PASS | PASS |

Lần đầu đạt 48/51: liên kết “Quay lại lịch sử đặt vé” trong detail đo được **143,16 × 19 CSS px** tại cả ba viewport, thấp hơn chiều cao tối thiểu 24 px theo phép kiểm yêu cầu. Lỗi đã sửa bằng `inline-flex min-h-6 items-center` cho liên kết, kèm test `BookingPages.test.jsx`. Lần chạy cuối đạt **51/51**, 17/17 mỗi viewport; log JSON lưu kết quả, computed focus, kích thước dialog và các nút.

Ảnh full-page:

- `117-history-360.png`, `117-detail-360.png`, `117-cancel-dialog-360.png`
- `117-history-768.png`, `117-detail-768.png`, `117-cancel-dialog-768.png`
- `117-history-1280.png`, `117-detail-1280.png`, `117-cancel-dialog-1280.png`

Đã xem ảnh detail 360 và dialog 1280: bố cục liên kết và dialog không thấy hỏng; ảnh full-page 360 cho thấy header sticky che một phần nội dung tại vị trí cuộn được chụp.

Giới hạn: chỉ Chrome headless giả lập viewport desktop, không phải thiết bị thật; HTTP localhost, không có HTTPS thật; chưa đo contrast và chưa thử trình đọc màn hình. Không bấm xác nhận hủy, không gửi hủy; script còn chặn POST tới `/cancel`. Phép đo target kiểm tra các `a`, `button`, `input` đang hiển thị trong main hoặc dialog theo yêu cầu; không thay thế audit accessibility đầy đủ.
