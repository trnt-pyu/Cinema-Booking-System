# Kịch bản demo S-06 — dự kiến 14 phút 30 giây

Bản nháp, chưa quay/chưa xác minh trên bản cuối. Owner D tổ chức và quay; A trình bày Auth/Customer; B trình bày dữ liệu và phối hợp; D trình bày vận hành, triển khai. Phân công là đề xuất, từng người cần xác nhận. Đối chiếu [requirements:76–108](../../requirements.md) và `e2e/tests/integrated/{admin,customer,booking,operations}.spec.js` (các test D10-E2E-01 đến 05). [D10 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) `8d57521` được review báo cáo 16 PASS/5 luồng; log yêu cầu đăng nhập, chưa tự đọc; không thay video hoặc nghiệm thu release.

## Chuẩn bị trước khi ghi

D ghi commit release thực tế, kiểm tra dữ liệu tổng hợp, suất `on_sale` còn hiệu lực, ghế trống, lịch và thời gian; B/D chuẩn bị tài khoản **Admin, Manager, Staff, Customer** và địa chỉ Guest tổng hợp, trao credential qua kênh an toàn. Chưa xác minh tài khoản/dataset release. Không hiện mật khẩu, OTP, token hay dữ liệu thật khi quay; che lúc nhập. Không diễn thành công giả: ghi lỗi/blocker nếu hệ thống không chạy. Theo [README:7–35](../../../README.md) và [deployment:5–9](../../deployment.md), tại thư mục gốc, trên máy demo được chủ động chuẩn bị:

```sh
docker compose up --build -d --wait
docker compose ps
```

SPA `http://localhost:5173`, Core health `http://localhost:3000/api/v1/health`, readiness `http://localhost:3000/api/v1/ready`, Payment readiness `http://localhost:3001/api/v1/ready`, Mailpit `http://localhost:8025`. D kiểm Notification readiness nội bộ theo README và PostgreSQL/dataset; không xuất cấu hình hoặc bí mật. Mailpit chỉ local. Lệnh chưa chạy trong lần soạn này. [Render Preview](https://cinema-booking-staging.onrender.com/) và [Swagger](https://cinema-booking-staging.onrender.com/docs/) là Preview lịch sử, giới hạn đọc theo [deployment:19](../../deployment.md); link live và SHA chưa xác minh. Không coi Preview là full cloud 3 services hay thay thế demo năm luồng. Ngoại lệ local cần giảng viên xác nhận.

| Thời gian | Người nói | Thao tác và điểm kiểm thực tế |
| --- | --- | --- |
| 00:00–01:00 | D | Nêu SHA, môi trường local Compose/Mailpit, health/readiness và giới hạn Preview. |
| 01:00–03:00 | B | **1 Thiết lập:** Admin tạo rạp, phòng/ghế, phim, combo, giá/suất chiếu. Kiểm ghế có giá và suất xuất hiện; D10 `admin.spec.js:4–33`. |
| 03:00–05:00 | A | **2 Đăng ký:** Customer đăng ký, xác thực email qua Mailpit, đăng nhập, hồ sơ/lịch sử; kiểm quyền và phục hồi phiên. D10 `customer.spec.js:4–37`; che OTP. |
| 05:00–07:30 | A | **3 Customer Booking:** chọn phim/suất/ghế/combo, kiểm tổng, Payment Simulator, vé và lịch sử; kiểm trạng thái booking, ghế, email vé QR. D10 `booking.spec.js:17–26`. |
| 07:30–10:00 | A | **4 Guest Booking:** dùng phiên Guest, chọn ghế/combo, nhập liên hệ tổng hợp, thanh toán, nhận email QR và tra cứu theo mã/OTP; kiểm kết quả và không để lộ mã. D10 `booking.spec.js:27` trở đi. |
| 10:00–13:00 | D | **5 Vận hành:** Manager mở bán suất, Staff check-in, kiểm vé đã dùng và trạng thái suất; trình bày bắt đầu/kết thúc khi bản cuối hỗ trợ. D10 `operations.spec.js:7` trở đi; không rút gọn thành chỉ check-in. |
| 13:00–14:30 | D và A | Minh họa hủy và theo dõi refund thực tế; kiểm lại trạng thái, nêu nếu chờ/thất bại. Tổng kết link, SHA, giới hạn và bằng chứng, kết thúc trước 15 phút. |

Nếu thao tác vận hành thực tế cần chờ thời gian suất hoặc gửi mail, chuẩn bị dữ liệu hợp lệ trước khi ghi; không thay bằng mock success. Đính URL video, thời lượng đo, SHA và kết quả từng checkpoint sau khi quay – **chưa có, owner D**. Sau #179 tích hợp, A/D đối chiếu lại và xác minh trên release; #182 đã merge `75518ad` theo Git.
