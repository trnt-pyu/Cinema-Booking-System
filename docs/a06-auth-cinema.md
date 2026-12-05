# A-06: Auth và quản trị rạp

## Phạm vi và tuyến

- Public: `/register`, `/verify-email`, `/login`; `/profile` yêu cầu đăng nhập.
- `/account/bookings` (lịch sử đặt vé) và `/account/bookings/:referenceCode` (chi tiết đặt vé) chỉ dành cho khách hàng đã đăng nhập.
- `/cinemas` mở cho khách và khách hàng, chỉ xem danh sách cụm rạp, tìm theo tên hoặc địa chỉ và phân trang. Mỗi cụm rạp có liên kết đến `/movies?cinemaId=<uuid>`.
- `/admin` yêu cầu admin/manager/staff; `/admin/cinemas`, `/admin/rooms` và `/admin/users` chỉ dành cho admin. Các trang Role B cũng được giới hạn theo vai trò của chúng. Backend vẫn là nơi thực thi phân quyền.
- Màn hình quản lý dùng API Cinema/Room/Seat của A-05 (#72). Đăng ký cần SMTP sender A-03 (`SMTP_HOST`/`SMTP_FROM`), nếu thiếu trả `503 NOTIFICATION_UNAVAILABLE`.
- `GET /users/me` trả hồ sơ từ database cho người dùng trong access token, không trả password hash. Staff/Manager nhận thêm `cinemaIds`; `cinemaId` chỉ có giá trị khi đúng một rạp. Response có `Cache-Control: no-store`.
- `PATCH /users/me` ngoài phạm vi, chưa triển khai.

## Khoảng trống hợp đồng cho C-08

- OpenAPI chưa định nghĩa schema phản hồi, tham số truy vấn hay phân trang cho `GET /api/v1/bookings/me`. Backend chưa có route lịch sử này (C-08, #31).
- `BookingDetail` chưa có tên phim, rạp, phòng, suất chiếu, danh sách ghế và combo. Giao diện đọc các trường tùy chọn dạng phẳng (`movieTitle`, `cinemaName`, `roomName`, `startsAt`, `seats`, `combos`) và hỗ trợ tên, giờ chiếu dạng lồng khi có.
- PR #129 (C-08, chưa merge) bổ sung route `GET /bookings/me` và `GET /bookings/:referenceCode`, trả `showtime.{movieTitle, cinemaName, roomName, startsAt}`, `seats[].label` và `items` (combo); `normalizeBooking` đọc cả dạng này. Quyết định (2026-12-06): trang khách hàng giữ ở `/account/bookings`; route `/bookings/history` của #129 không dùng. Cần kiểm lại với API thật sau khi #129 merge.
- Thao tác hủy phụ thuộc C-10 (#120). Truy cập vé điện tử phụ thuộc hợp đồng D-05/D-06.

## Quản lý tài khoản và phân quyền (A-07)

- `/admin/users` (Admin): danh sách phân trang 50 tài khoản, tạo Staff (Manager được cấp bằng đổi role), đổi role và phân công nhiều rạp. Không tự đổi quyền của mình; luôn còn ít nhất một Admin.
- Mọi thay đổi role tăng `authorization_version` và thu hồi refresh sessions, người dùng phải đăng nhập lại. Chỉ đổi phân công thì không thu hồi phiên; quyền mới có hiệu lực ở request tiếp theo.
- Manager có nhiều rạp chọn "Rạp đang quản lý" trên header; đây là bộ lọc giao diện, không cấp thêm quyền. Client xóa cache khi role hoặc danh sách rạp thay đổi.
- Chi tiết migration: [a07-auth-version-migration.md](a07-auth-version-migration.md). Giới hạn đầu vào và ma trận phân quyền: [api-contract.md](api-contract.md), [testing.md](testing.md) mục 8.

## Trạng thái phiên

Access token chỉ ở bộ nhớ tab; refresh token trong cookie HttpOnly, SameSite=Strict, Path=/api/v1/auth, Secure khi frontend dùng HTTPS. Refresh/logout yêu cầu Origin hoặc Referer khớp FRONTEND_ORIGIN và X-Session-User; browser gửi credentials. Khi tải lại trang, ứng dụng khôi phục phiên bằng cookie còn hiệu lực và chỉ lưu UUID tài khoản trong sessionStorage của tab hiện tại; tab mới bắt đầu ở trạng thái Guest. Cookie được chia sẻ giữa các tab: Web Locks tuần tự hóa thao tác nếu trình duyệt hỗ trợ; backend từ chối refresh/logout nếu cookie thuộc tài khoản khác. Nếu Web Locks không khả dụng, hai tab refresh đồng thời có thể kích hoạt cơ chế phát hiện tái sử dụng và buộc đăng nhập lại.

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
