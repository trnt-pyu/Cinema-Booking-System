# A-16 / #158 — Bằng chứng trình duyệt với API và PostgreSQL thật (#111, #114, #117)

**Code:** nhánh `feat/A-16-auth-notification-caller` (PR #170), cây làm việc tại commit `ec6c149` (tất cả thay đổi code A-16 đã commit; chỉ thêm tài liệu sau đó). **Ngày chạy:** 2026-12-13.
**Môi trường:** Linux, Node.js 24, PostgreSQL 17 (Docker tạm, DB mới `cinema_a16e2e`, 33 migration), Core Express chạy thật (`node src/server.js`, `NODE_ENV=development`), Vite dev server `localhost:5173` (cùng origin, proxy `/api`), Google Chrome headless qua Playwright. Dữ liệu tổng hợp (1 Customer, 12 cụm rạp, 1 booking đã xác nhận), khóa dịch vụ Ed25519 sinh tạm, không có secret thật.
**Cách chạy lại:** `seed-e2e.mjs` rồi `seed-booking.mjs` (cần `DATABASE_URL`), khởi động backend và Vite, rồi `OUT=<thư mục> node e2e-a16.mjs` và `OUT=<thư mục> node e2e-117.mjs` (cần gói `playwright`).

## Kết quả: 29/29 kiểm tra đạt

| Issue | Kiểm tra | Log |
| --- | --- | --- |
| #111 | Đăng nhập qua UI; tải lại `/profile` vẫn giữ phiên với đúng 1 `/auth/refresh` trả 200; không có access token trong `localStorage`/`sessionStorage` (chỉ có UUID tài khoản); cookie `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth` (Secure tắt vì HTTP local); hai tab cùng phiên tải lại đồng thời đều 200; xóa cookie thì về `/login` với đúng 1 refresh bị từ chối (400), không lặp lại sau 3,5 giây, UUID bị xóa | [e2e-log.txt](e2e-log.txt) (9 dòng đầu) |
| #114 | Guest mở `/cinemas` không cần đăng nhập, 10 cụm rạp trang 1 và 2 cụm trang 2; tìm kiếm cắt khoảng trắng và về trang 1 (`?page=1&limit=10&q=Beta`); liên kết `/movies?cinemaId=<uuid>`; trạng thái rỗng, xóa từ khóa, lỗi mạng và nút thử lại; không có thao tác CRUD của Admin; không tràn ngang ở 360 và 768 px | [e2e-log.txt](e2e-log.txt) |
| #117 | Lịch sử liệt kê booking thật; trang chi tiết hiện phim/rạp/tổng tiền từ API; nút "Hủy đặt vé" chỉ mở hộp xác nhận (chưa gửi request); đóng hộp không gửi request; bấm đúp "Xác nhận hủy" gửi đúng **1** `POST /bookings/:id/cancel`; kết quả 503 thật của Core được hiện là "Dịch vụ hủy vé tạm thời chưa sẵn sàng" và hộp thoại giữ mở để thử lại; không tràn ngang ở 360 px | [e2e-117-log.txt](e2e-117-log.txt) |

Ảnh: `111-*.png`, `114-cinemas-*.png`, `117-*.png` trong thư mục này.

## Không chạy / giới hạn (không tính là đạt)

- **#117 hủy thành công và hoàn tiền không được kiểm trong trình duyệt:** Payment Service không chạy trong lần này nên Core trả 503. Luồng 202/200 và `refund_pending` chỉ có bằng chứng test đơn vị và hợp đồng (`BookingPages.test.jsx`, `booking.cancellation-check.mjs`, Role C/D); chưa có bằng chứng trình duyệt.
- **#111:** chỉ Chrome (có Web Locks); chưa chạy trình duyệt không có Web Locks. Cờ `Secure` chỉ kiểm bằng test production ở HTTPS (`auth.origin-policy.test.js`, `auth.cookie.test.js`), chưa kiểm trên HTTPS thật; Role D xác nhận trên staging.
- **#114:** dữ liệu 12 rạp tổng hợp; dataset nghiệm thu của Role B (B12 #168) chưa dùng.
- Một tab mới mở luôn là Guest theo thiết kế (UUID nằm trong `sessionStorage` của từng tab); kịch bản hai tab dùng cùng UUID như một tab nhân bản.
- Không chạy Lighthouse, trình duyệt khác Chrome, hay thiết bị thật.
