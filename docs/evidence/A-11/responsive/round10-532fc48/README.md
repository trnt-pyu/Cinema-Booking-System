# Vòng 10, bổ sung đợt 4D (2026-12-20)

Source ứng dụng `532fc48f025c7af32f260c53aad42ef3bba02634`; HEAD worktree `758748c8f4a562415f311a72058f3fbe940ccc15`. `git diff 532fc48 HEAD -- frontend backend shared e2e` không có thay đổi. Bằng chứng vòng trước giữ nguyên trong [run.txt](run.txt), [results.json](results.json).

Đợt 4D: bản sao từ `git archive HEAD`, `npm ci --no-audit --no-fund` cho backend, frontend, e2e đều exit 0; PostgreSQL 17, Mailpit image có sẵn; migrate, seed và cấp tài khoản tổng hợp; Core, Payment, Notification, Vite native, Chrome headless, HTTP local. Cổng dùng 56321–56326, không dùng 3001. Bốn endpoint readiness trả thành công trước kiểm thử. Không dùng dữ liệu khách thật. Hai ca lỗi Profile dùng `page.route`, không phải lỗi API thật. Mỗi lượt khởi tạo database mới; không chạy lại các ca 4A đã PASS. Kết quả cấu trúc, không có giá trị cookie hay credential: [lượt đầu](round4d-attempt1.json), [Profile](round4d-profile.json), [bàn phím và phiên lần đầu](round4d-keyboard.json), [thử lại](round4d-retry.json); [script thử lại](round4d-retry.mjs). Script chỉ mô tả lượt thử lại cuối, không phải script cho tất cả lượt.

| Ca yêu cầu | Kết quả đợt 4D và giới hạn |
| --- | --- |
| Profile: trường rỗng | **FAIL theo ca yêu cầu**: xóa cả tên và số điện thoại, bấm lưu: lưu thành công, 0 trường `aria-invalid`, không hiện lỗi bắt buộc ([JSON](round4d-profile.json)). Schema cho phép null/optional tại [user.js:2](../../../../../shared/validation/user.js#L2), form chuyển rỗng thành null tại [AuthPages.jsx:347](../../../../../frontend/src/features/auth/AuthPages.jsx#L347); cần owner xác nhận yêu cầu bắt buộc trước khi coi là lỗi sản phẩm. Không sửa source. |
| Profile: 409/500 | **PASS** ở từng mã: route chặn PATCH `/api/v1/users/me`, trả lỗi tổng hợp; kiểm tra thông báo và giữ cả hai giá trị nhập. [JSON](round4d-profile.json). |
| Checkout autofill | Chưa xác minh: chưa dựng hành trình checkout trong đợt này. |
| History loading | **PASS**: giữ phản hồi `/bookings/me` bằng route, quan sát `Đang tải lịch sử đặt vé...`, rồi cho request đi tiếp ([lượt đầu](round4d-attempt1.json)). Đây là độ trễ mô phỏng, backend vẫn thật. |
| History pagination | Chưa xác minh: chưa tạo hơn 10 booking tổng hợp để có trang thứ hai. |
| Detail và ownership | API không gửi Authorization tới mã tổng hợp không tồn tại trả **401** ([JSON](round4d-keyboard.json)); chưa xác minh ownership user B với booking thật của user A trên UI/API, hay CTA theo các trạng thái. Không suy 401 thành bằng chứng IDOR. |
| Refresh và logout | **PASS có giới hạn**: reload đổi giá trị cookie refresh (chỉ ghi boolean), vẫn đăng nhập; trước logout localStorage `[]`, sessionStorage `[cinema.session-user-id]`, cookies `[cinema_refresh]`; sau logout ba danh sách đều rỗng. [JSON](round4d-retry.json). HTTP local không chứng minh Secure/HTTPS; staging HTTPS chưa có/chưa xác minh – owner D. |
| Hủy 202, 503 và reconciliation | Chưa xác minh trong đợt 4D: chưa tạo booking hợp lệ và chưa thực hiện ngắt Payment để kiểm tra hai ca. [Integration rerun lịch sử](../../integration-rerun/README.md) là SHA khác, không thay thế lần này. |
| Bàn phím và kích thước | Profile: Enter mở form, Space đóng qua nút Hủy; nút sửa 137,80 × 40 px tại 360/768/1280. History: focus select, ArrowDown và Enter chọn pending tại ba độ rộng ([JSON](round4d-keyboard.json), [thử lại 768](round4d-retry.json)). Chưa kiểm toàn bộ control, Space/Esc cho select, phân trang, Detail/dialog hoặc contrast mới; không kết luận WCAG đầy đủ. |

Lượt đầu ghi `profile-empty PASS` sai vì kiểm tra trên danh sách rỗng; **vô hiệu**, không dùng làm bằng chứng. Hai ca Profile 409/500 lượt đầu timeout sau khi form đã đóng, không chứng minh lỗi sản phẩm; thử lại đạt. Ở lượt bàn phím, 768 trả lựa chọn rỗng và session timeout do selector sai; xem kết quả không thành công trong JSON và lượt thử lại có chờ trạng thái tải xong, dùng đúng selector. Không xóa lịch sử các lần chạy.

## Đối chiếu review #179

- Role D điểm 1 và Role B điểm 2: hành trình link tới OTP/QR, CTA không đủ điều kiện: bằng chứng và hạn chế hiện hành xem [integration-rerun](../../integration-rerun/README.md); đợt 4D chưa chạy lại hành trình này. Guard hiện có tại [BookingDetailPage.jsx:80](../../../../../frontend/src/features/account/BookingDetailPage.jsx#L80), các trường hợp test tại [BookingPages.test.jsx:197](../../../../../frontend/src/features/account/BookingPages.test.jsx#L197); chưa chạy các test ấy trong đợt 4D.
- Role D điểm 2 và Role B điểm 3: số đo focus/select vòng 10 trong [README responsive](../README.md#vòng-10--native-trên-532fc48), thêm các kiểm tra giới hạn ở bảng trên; các control và contrast chưa đo vẫn chưa xác minh.
- Role D điểm 3 và Role B điểm 3: đối chiếu hiện hành ở [bảng AC testing](../../../../testing.md#a-11--117--bổ-sung-vòng-10) và [README responsive](../README.md); trạng thái lịch sử không phải kết quả HEAD. Mô tả PR/re-request review chưa cập nhật vì yêu cầu không dùng GitHub. HTTPS thật chưa có/chưa xác minh – owner D.
- Role B điểm 1: guard các điều kiện hoàn tiền và thông báo đã hiện diện ở [BookingDetailPage.jsx:80](../../../../../frontend/src/features/account/BookingDetailPage.jsx#L80); chưa chạy lại test source trong đợt này.
- Role B điểm 4: comment cổng hiện ghi 3030/3031/3032 tại [e2e-idor-404.mjs:1](../../integration-rerun/e2e-idor-404.mjs#L1), [refund-proxy.mjs:2](../../integration-rerun/refund-proxy.mjs#L2). Đã bỏ mật khẩu fixture mặc định khỏi sáu script integration-rerun và yêu cầu biến `FIXTURE_PASSWORD`; lịch sử kết quả không bị thay đổi, script đã cập nhật chưa được chạy lại với stack cũ.
- Google Docs các tab được giao Role A: chưa xác minh – owner A; PDF/video: chưa xác minh – owner nhóm; cloud/staging HTTPS: chưa xác minh – owner D. Không tự xác nhận đóng #117.

## Cleanup đợt 4D

Bốn tiến trình native đã được script gửi SIGTERM; các container và volume tiền tố `cbs-a-r11` không còn trong kết quả kiểm tra Docker. `df -h /`: còn 2,6 GB. Lệnh xóa thư mục tạm `/tmp/cbs-a-r11` bị hệ thống xét duyệt tự động từ chối; thư mục vẫn còn. Script sinh secret trong bộ nhớ; các tệp phụ thuộc và bản sao tạm vẫn tồn tại trong thư mục đó.
