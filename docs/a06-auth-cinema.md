# A-06: Auth và quản trị rạp

## Phạm vi và tuyến

- Public: `/register`, `/verify-email`, `/login`; `/profile` yêu cầu đăng nhập.
- `/account/bookings` (lịch sử đặt vé) và `/account/bookings/:referenceCode` (chi tiết đặt vé) chỉ dành cho khách hàng đã đăng nhập.
- `/cinemas` mở cho khách và khách hàng, chỉ xem danh sách cụm rạp, tìm theo tên hoặc địa chỉ và phân trang. Mỗi cụm rạp có liên kết đến `/movies?cinemaId=<uuid>`.
- `/admin` yêu cầu admin/manager/staff; `/admin/cinemas`, `/admin/rooms` và `/admin/users` chỉ dành cho admin. Các trang Role B cũng được giới hạn theo vai trò của chúng. Backend vẫn là nơi thực thi phân quyền.
- Màn hình quản lý dùng API Cinema/Room/Seat của A-05 (#72). Đăng ký cần SMTP sender A-03 (`SMTP_HOST`/`SMTP_FROM`), nếu thiếu trả `503 NOTIFICATION_UNAVAILABLE`; nếu đã cấu hình mà SMTP lỗi lúc chạy, đăng ký công khai vẫn trả `202` (xem mục #110 bên dưới).
- `GET /users/me` trả hồ sơ từ database cho người dùng trong access token, không trả password hash. Staff/Manager nhận thêm `cinemaIds`; `cinemaId` chỉ có giá trị khi đúng một rạp. Response có `Cache-Control: no-store`.
- `PATCH /users/me` ngoài phạm vi, chưa triển khai.

## Khoảng trống hợp đồng cho C-08

- C-08 (#129, đã merge) đã thêm route `GET /api/v1/bookings/me` và `GET /api/v1/bookings/:referenceCode` cùng schema, tham số lọc và phân trang trong OpenAPI. Khoảng trống còn lại: API không trả `holdExpiresAt` nên đơn chờ thanh toán không hiện hạn giữ chỗ.
- Giao diện đọc `showtime.{movieTitle, cinemaName, roomName, startsAt}`, `seats[].label` và `items` (combo); `normalizeBooking` đọc cả dạng này. Quyết định (2026-12-06): trang khách hàng giữ ở `/account/bookings`; route `/bookings/history` của #129 không dùng. Chưa chạy trình duyệt với API thật (cùng nghiệm thu D-10).
- Thao tác hủy phụ thuộc C-10 (#120). Truy cập vé điện tử phụ thuộc hợp đồng D-05/D-06.

## Quản lý tài khoản và phân quyền (A-07)

- `/admin/users` (Admin): danh sách phân trang 50 tài khoản, tạo Staff (Manager được cấp bằng đổi role), đổi role và phân công nhiều rạp. Không tự đổi quyền của mình; luôn còn ít nhất một Admin.
- Mọi thay đổi role tăng `authorization_version` và thu hồi refresh sessions, người dùng phải đăng nhập lại. Chỉ đổi phân công thì không thu hồi phiên; quyền mới có hiệu lực ở request tiếp theo.
- Manager có nhiều rạp chọn "Rạp đang quản lý" trên header; đây là bộ lọc giao diện, không cấp thêm quyền. Client xóa cache khi role hoặc danh sách rạp thay đổi.
- Chi tiết migration: [a07-auth-version-migration.md](a07-auth-version-migration.md). Giới hạn đầu vào và ma trận phân quyền: [api-contract.md](api-contract.md), [testing.md](testing.md) mục 8.

## Quyết định: không lộ email đã đăng ký (#110)

Nhóm ưu tiên bảo mật hơn việc báo "email trùng" ở màn hình đăng ký (quyết định ngày 2026-12-06). Đề bài (Flow 02) liệt kê "email trùng" là trường hợp cần xử lý; trường hợp này được xử lý ở phía chủ email thay vì ở phản hồi API:

- `POST /auth/register` luôn trả `202` cùng nội dung, kể cả khi email đã có tài khoản; không có `userId`.
- Email chưa xác thực (role `customer`): **thay mật khẩu** bằng mật khẩu của yêu cầu mới, vô hiệu mã cũ chưa dùng rồi gửi mã mới. Tài khoản `staff`, `manager`, `admin` chưa xác thực (do Admin tạo) không bao giờ bị đổi mật khẩu hay mã qua đăng ký công khai; response vẫn là `202` như cũ.
- Email đã xác thực: gửi email thông báo "đã có tài khoản"; không tạo gì, không đổi mật khẩu.
- Khi SMTP đã cấu hình nhưng đang lỗi, đăng ký công khai vẫn trả `202` cho mọi nhóm tài khoản: email mới được rollback, tài khoản có sẵn giữ nguyên mật khẩu và mã, lỗi được ghi log `verification_delivery_failed` phía server. Nhờ vậy mã trạng thái không lộ việc có thử gửi mail hay không. Hệ quả: người dùng thật không biết mail chưa gửi được. Chưa cấu hình SMTP thì `503 NOTIFICATION_UNAVAILABLE` cho mọi tài khoản. Admin tạo Staff vẫn nhận `409` hoặc `503` (đã xác thực quyền Admin).
- Chưa làm: cân bằng thời gian phản hồi giữa hai trường hợp (cả hai đều chờ gửi SMTP đồng bộ nên gần nhau, chưa đo).
- Giới hạn gửi mã: mỗi email được cấp tối đa 3 mã mỗi 15 phút (quá giới hạn vẫn trả `202`, không gửi mã, không đổi mật khẩu), cộng với rate limit 5 lần mỗi 15 phút theo IP của D-09.

## Xác thực email bằng mã và mật khẩu

Trang `/verify-email` yêu cầu mã trong email và mật khẩu hiện tại. Nếu một yêu cầu đăng ký khác đã thay mật khẩu của tài khoản khách hàng chưa xác thực, hãy đăng ký lại bằng mật khẩu của bạn rồi dùng mã mới nhất. Tài khoản `staff`, `manager` và `admin` do Admin tạo cần mật khẩu Admin đã đặt để hoàn thành bước xác thực.

## Đặt lại mật khẩu (#109)

- `POST /auth/forgot-password` luôn trả `202` cùng nội dung (email lạ, chưa xác thực hay đã xác thực đều như nhau). Chỉ tài khoản đã xác thực nhận email; email gửi sau khi đã quyết định phản hồi và lỗi gửi bị bỏ qua có chủ đích để không lộ email nào có tài khoản. Yêu cầu lặp trong 60 giây không gửi thêm; mỗi tài khoản có tối đa 3 lượt gửi email đặt lại mật khẩu trong 60 phút (quá hạn mức vẫn trả `202` mà không gửi); rate limit 5 lần mỗi 15 phút theo IP. Liên kết trước vẫn dùng được khi lượt gửi mới đang chờ hoặc thất bại, nếu còn hạn và chưa dùng. Khi SMTP chấp nhận email mới, các liên kết cũ hơn hết hiệu lực. Nếu gửi lỗi, hệ thống giữ dòng token mới, đánh dấu `used: true` và vẫn tính lượt đó vào cả hai giới hạn theo tài khoản. Thiếu `AUTH_VERIFICATION_PEPPER` và `AUTH_JWT_SECRET` thì cả `forgot-password` lẫn `reset-password` trả `503 AUTH_NOT_CONFIGURED` cho mọi email.
- Token ngẫu nhiên 32 byte, chỉ lưu HMAC (`password_reset_tokens.token_hash`), hiệu lực 30 phút, dùng một lần. Liên kết dạng `FRONTEND_ORIGIN/reset-password#token=...`; khi `FRONTEND_ORIGIN` không hợp lệ, email chứa token trần.
- `POST /auth/reset-password`: đổi mật khẩu, tăng `authorization_version` (access token đang còn hạn bị từ chối ngay), thu hồi mọi refresh session và mọi liên kết còn lại. Không tự đăng nhập; người dùng quay lại trang đăng nhập.
- Trang `/forgot-password` và `/reset-password`; trang đặt lại xóa fragment khỏi URL sau khi đọc token.
- Chưa làm: gửi email xác nhận "mật khẩu đã đổi", kiểm tra trên SMTP thật và trên Chrome thật với email thật. Preview staging (D-08) chặn toàn bộ `/api/v1/auth/*` nên tính năng chưa dùng được trên staging.

## Trạng thái phiên

Access token chỉ ở bộ nhớ tab; refresh token trong cookie HttpOnly, SameSite=Strict, Path=/api/v1/auth, Secure khi frontend dùng HTTPS. Login/refresh/logout yêu cầu header Origin khớp chính xác FRONTEND_ORIGIN (Referer một mình không đủ, #158); riêng refresh/logout còn cần X-Session-User (login không cần); browser gửi credentials. Khi tải lại trang, ứng dụng khôi phục phiên bằng cookie còn hiệu lực và chỉ lưu UUID tài khoản trong sessionStorage của tab hiện tại; tab mới bắt đầu ở trạng thái Guest. Cookie được chia sẻ giữa các tab: Web Locks tuần tự hóa thao tác nếu trình duyệt hỗ trợ; backend từ chối refresh/logout nếu cookie thuộc tài khoản khác. Nếu Web Locks không khả dụng, hai tab refresh đồng thời có thể kích hoạt cơ chế phát hiện tái sử dụng và buộc đăng nhập lại.

## Sơ đồ ghế

Admin thêm ghế thường/VIP hoặc thêm, xóa từng cặp ghế đôi. Các ghế đôi gửi `id` và `couplePairId` đối ứng theo contract A-05. API chặn thay sơ đồ khi phòng đã có suất chiếu. Giá ghế đôi và việc Booking giữ nguyên tử cả cặp vẫn chờ Role C thống nhất trên #72.

## Kiểm thử

```bash
cd backend && npm test && npm run lint
cd ../frontend && npm test && npm run lint && npm run build
```

Đã kiểm tra trình duyệt với PostgreSQL, SMTP sandbox và tổ hợp A-03 (`bcf1223`), A-04 (`c3c36a7`), A-05 (`56612b4`): đăng ký → nhận mã → xác thực → đăng nhập → hồ sơ → đăng xuất; tạo/sửa/xóa rạp và phòng; tạo/lưu cặp ghế đôi. Tổ hợp này đạt 140 unit test backend, 52 test frontend, lint, build và 12 kiểm tra PostgreSQL. Axe WCAG 2/2.1 A/AA không báo lỗi trong vùng nội dung màn đăng nhập và quản lý rạp mobile; đây không phải audit toàn bộ ứng dụng. Dữ liệu và email trong ảnh là dữ liệu kiểm thử.

- [Đăng nhập desktop](evidence/A-06/login-desktop.png)
- [Quản lý cụm rạp desktop](evidence/A-06/cinemas-desktop.png)
- [Hồ sơ mobile](evidence/A-06/profile-mobile.png)

Chuyển đổi #73 thay đổi hợp đồng: triển khai frontend và backend cùng phiên bản, cấu hình `FRONTEND_ORIGIN` đúng origin HTTPS của trình duyệt và dùng frontend/API cùng site cho SameSite=Strict. Client cũ gửi refresh token trong body không còn hoạt động và cần đăng nhập lại; rollback cần triển khai đồng bộ cả hai phần.

- [Ảnh responsive và danh sách PR Role A (A-09)](evidence/A-09/README.md)
