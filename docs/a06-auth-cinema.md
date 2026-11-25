# A-06: Auth và quản trị rạp

## Phạm vi và tuyến

- Public: `/register`, `/verify-email`, `/login`; `/profile` yêu cầu đăng nhập.
- `/admin` yêu cầu admin/manager/staff; `/admin/cinemas` và `/admin/rooms` chỉ dành cho admin. Các trang Role B cũng được giới hạn theo vai trò của chúng. Backend vẫn là nơi thực thi phân quyền.
- Màn hình quản lý dùng API Cinema/Room/Seat của A-05 (#72). Auth đăng ký cần SMTP sender A-03 (#70). Bộ xác thực A-04 (#74) được dùng khi nhánh đó tích hợp.
- `GET /users/me` trả hồ sơ từ database cho người dùng trong access token, không trả password hash.

## Trạng thái phiên

Access token chỉ ở bộ nhớ tab; refresh token trong cookie HttpOnly, SameSite=Strict, Path=/api/v1/auth, Secure khi frontend dùng HTTPS. Refresh/logout yêu cầu Origin hoặc Referer khớp FRONTEND_ORIGIN và X-Session-User; browser gửi credentials. Tải lại trang vẫn cần đăng nhập lại. Cookie được chia sẻ giữa các tab: Web Locks tuần tự hóa thao tác nếu trình duyệt hỗ trợ; backend từ chối refresh/logout nếu cookie thuộc tài khoản khác. Nếu Web Locks không khả dụng, hai tab refresh đồng thời có thể kích hoạt cơ chế phát hiện tái sử dụng và buộc đăng nhập lại.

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
