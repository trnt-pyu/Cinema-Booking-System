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

## Lượt bổ sung 2026-12-13 chiều (review của Role D 10:59, mục 3): 30/30 kiểm tra đạt

**Code:** nhánh `feat/A-16-auth-notification-caller`, cây làm việc ở merge `8e73174` (Core, Payment và frontend không đổi mã nguồn so với `ec6c149`; chỉ thêm test, tài liệu và script seed). **Môi trường khác lượt đầu:** có **Payment Service thật** (`node src/payment-server.js`, cổng 3011, simulator bật) nói chuyện với Core (cổng 3010) bằng hai cặp khóa Ed25519 sinh tạm và `INTERNAL_API_KEY` tổng hợp; DB mới `cinema_a16e3` với 2 Customer, 12 rạp, 3 booking đã xác nhận (mỗi booking có thanh toán `succeeded` và một vé `valid`). Không có secret thật.
**Cách chạy lại:** `seed-e2e.mjs`, `seed-other.mjs`, rồi `N=0`, `N=1`, `N=2 node seed-booking.mjs` (ba booking ở ba rạp), khởi động Core, Payment và Vite (đặt `API_PROXY_TARGET` và `PAYMENT_API_PROXY_TARGET`), rồi `OUT=<thư mục> node e2e-117-success.mjs` và `OUT=<thư mục> node e2e-d-review.mjs` (script thứ hai sửa `refresh_sessions` trong DB để mô phỏng phiên bị thu hồi hoặc hết hạn).

| Issue | Kiểm tra | Log |
| --- | --- | --- |
| #117 (9) | Lịch sử có ba booking thật chưa hủy; bấm đúp xác nhận gửi đúng 1 `POST /bookings/:id/cancel` và **Core trả 200 sau khi gọi Payment Service thật**; giao diện hiện "Đã hủy đặt vé và hoàn tiền.", nút hủy biến mất, tải lại trang vẫn "Đã hủy" và "Đã hoàn tiền", lịch sử hiện booking đã hoàn tiền và hai booking còn lại không đổi; một Customer khác mở booking đó nhận **404** và không thấy dữ liệu. Đối chiếu database sau lần chạy: booking `cancelled`, payment `refunded`, intent `completed`, vé `cancelled`, hai booking kia vẫn `confirmed`/`succeeded`/`valid` | [e2e-117-success-log.json](e2e-117-success-log.json) |
| #111 (9) | Phiên refresh **bị thu hồi** phía server: tải lại về `/login` với đúng 1 refresh bị 401, không lặp, UUID bị xóa; phiên **hết hạn** trong database: tương tự; **hai tab cùng cookie và cùng UUID** đều khôi phục được; sau khi một tab đăng xuất, tab còn lại tải lại về `/login` với đúng 1 refresh bị từ chối (400 do thiếu cookie) và không lặp | [e2e-d-review-log.json](e2e-d-review-log.json) |
| #114 (12) | Guest và Customer đăng nhập cùng thấy 10 rạp ở trang 1, không có nút CRUD Admin; tìm theo **địa chỉ** (`3 Đường mẫu`) ra đúng 1 rạp; lọc phim theo UUID rạp: rạp có suất chiếu liệt kê phim (API trả 1), rạp **không có suất** trả 0 và hiện trạng thái rỗng, không phải lỗi; suất chiếu theo UUID rạp trên trang chi tiết phim (chọn tab ngày rồi chọn rạp): rạp có suất hiện đúng dòng "Alpha Cinema Hà Nội 19:03 ~ 20:43 Phòng E2E", rạp không có suất hiện "Không có suất chiếu nào cho ngày … tại rạp bạn đã chọn"; bàn phím: gõ vào ô tìm kiếm rồi Enter, Tab tới liên kết "Xem phim tại rạp" có viền focus 2px, Enter mở `/movies?cinemaId=<uuid>` | [e2e-d-review-log.json](e2e-d-review-log.json) |

Ảnh bổ sung: `111-revoked-session-login.png`, `111-second-tab-after-logout.png`, `114-search-by-address-1280.png`, `114-movies-for-cinema-with-film-1280.png`, `114-movies-for-cinema-without-film-1280.png`, `114-showtimes-cinema-with-screening-1280.png`, `114-showtimes-cinema-without-screening-1280.png`, `114-keyboard-focus-1280.png`, `117-cancel-success-1280.png`, `117-detail-refunded-1280.png`, `117-history-after-cancel-1280.png`, `117-other-customer-404-1280.png`.

## Lượt bổ sung 3 (review Role D 12:54): `refund_pending` (202) và IDOR 404, 20 kiểm tra đạt

**Môi trường:** như lượt 2 (Core, Payment Service thật, PostgreSQL 17 `cinema_a16e3`, Vite, Chrome headless), cộng một proxy gây lỗi `refund-proxy.mjs` (cổng 3012) đặt giữa Core và Payment (`PAYMENT_SERVICE_URL` của Core trỏ vào proxy) và `INTERNAL_HMAC_SECRET` tổng hợp để Payment đọc được Core. Không có secret thật.
**Cách chạy lại:** `refund-proxy.mjs` ghi `drop`/`pass` vào file `proxy.mode` cạnh nó; `OUT=<thư mục> DATABASE_URL=… node e2e-117-pending.mjs` và `node e2e-idor-404.mjs`.

| Issue | Kiểm tra | Log |
| --- | --- | --- |
| #117 (13) | Proxy cắt kết nối của yêu cầu refund **trước khi tới Payment**: Core trả **202**; UI hiện "Đã gửi yêu cầu hủy, đang chờ hoàn tiền." và **không** hiện "Đã hủy đặt vé và hoàn tiền." hay "Đã hoàn tiền"; database lúc đó: booking `confirmed`, payment `succeeded`, intent `refund_pending`, vé `valid`; **tải lại trang trong lúc gián đoạn: trang chi tiết lấy `cancellation.status = refund_pending` từ API (trường mới, additive), vẫn hiện "đang chờ hoàn tiền" và không còn nút "Hủy đặt vé"**; khôi phục đường truyền thì worker đối soát của Core tự hoàn tất sau 10 giây: booking `cancelled`, payment `refunded`, intent `completed`, vé `cancelled`, trang chi tiết hiện "Đã hủy" và "Đã hoàn tiền", không còn nút hủy và không còn ghi chú chờ; nhật ký proxy: refund bị cắt rồi đúng 1 lần được chuyển tới Payment (không hoàn tiền trùng) | [e2e-117-pending-log.json](e2e-117-pending-log.json) |
| IDOR (7) | HTTP thật tới Core và Payment: Customer khác gọi `POST /bookings/:id/cancel`, `DELETE /bookings/:id/hold`, `POST /payments/process`, `GET /payments/:bookingId` trên booking của người khác đều nhận **404 `BOOKING_NOT_FOUND`**, giống hệt booking không tồn tại; chủ sở hữu vẫn đọc được thanh toán của mình (200); token sai vẫn 401; booking không bị đổi | [e2e-idor-404-log.json](e2e-idor-404-log.json) |

Ảnh: `117-refund-pending-202-1280.png`, `117-detail-during-pending-1280.png`, `117-detail-after-recovery-1280.png`, `117-history-after-recovery-1280.png`.

**Đã sửa theo review Role D (13:26):** trước đây sau 202 và tải lại, nút "Hủy đặt vé" hiện lại vì DTO chi tiết không có trạng thái hủy. Nay DTO chi tiết của chủ sở hữu có `cancellation: { status }` (lấy từ cancellation intent mới nhất, không thêm endpoint hay migration) và UI dựa vào đó, không suy diễn từ state phía client.

## Không chạy / giới hạn (không tính là đạt)

- **#117 `refund_pending` (202):** đã có bằng chứng trình duyệt với gián đoạn do proxy cắt cuộc gọi refund **trước khi tới Payment** (lượt bổ sung 3). Kiểu "Payment đã hoàn tiền nhưng response bị mất" chỉ có test PostgreSQL (`booking.cancellation-check.mjs`, Role C), chưa chạy trong trình duyệt.
- **Revoked/expired:** mô phỏng bằng cách sửa `refresh_sessions` trong DB tạm (đúng trạng thái mà API thật tạo ra khi thu hồi hoặc hết hạn), không chờ 7 ngày thật.
- **Hai tab:** vẫn dùng cách chèn cùng UUID vào `sessionStorage` của tab thứ hai (xem dưới); không chứng minh được hành vi "mở tab mới từ liên kết" vì tab mới luôn là Guest theo thiết kế.
- **#111:** chỉ Chrome (có Web Locks); chưa chạy trình duyệt không có Web Locks. Cờ `Secure` chỉ kiểm bằng test production ở HTTPS (`auth.origin-policy.test.js`, `auth.cookie.test.js`), chưa kiểm trên HTTPS thật; Role D xác nhận trên staging.
- **#114:** dữ liệu 12 rạp tổng hợp; dataset nghiệm thu của Role B (B12 #168) chưa dùng.
- Một tab mới mở luôn là Guest theo thiết kế (UUID nằm trong `sessionStorage` của từng tab); kịch bản hai tab dùng cùng UUID như một tab nhân bản.
- Không chạy Lighthouse, trình duyệt khác Chrome, hay thiết bị thật.
