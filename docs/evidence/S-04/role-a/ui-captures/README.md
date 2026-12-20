# S-04 — ảnh UI vòng 8b

Ngày 20/12/2026, Chrome headless 1280×850, dữ liệu tổng hợp trên PostgreSQL/Mailpit và Core/Payment/Notification/Vite local, source ứng dụng `dcd6473bed043b3d67faa3ad50dc298b3a4c7148` từ [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179). HEAD tài liệu #184 là `ed26b4e9436d4549eb5b4fca5df0082ca2abb968`: backend tree giống, frontend khác ba file Account (`BookingDetailPage.jsx`, `BookingHistoryPage.jsx`, `BookingPages.test.jsx`). Ảnh Customer History/Detail thể hiện source #179, không xác nhận HEAD #184. Ảnh được chụp với input che kín, không chụp OTP, token hoặc QR; mã đặt vé là dữ liệu tổng hợp của lần chạy cô lập. Ảnh là minh chứng UI tại từng bước, không chứng minh đầy đủ các invariant backend hay nghiệm thu issue.

| Cảnh | Evidence và giới hạn |
| --- | --- |
| Guest phim → rạp/ngày/suất | [Danh sách](guest-movies.png), [chi tiết](guest-movie.png), [suất](guest-showtime.png) |
| Guest ghế → combo → thanh toán | [Ghế](guest-seat.png), [combo](guest-combo.png), [payment](guest-payment.png) |
| Guest success / failed | [Success](guest-success-success.png), [failed](guest-failed.png); là hai lượt đặt riêng |
| Guest tra cứu | [Form vòng 8b](guest-lookup.png); vòng 10: [trước OTP](round10/guest-before-otp.png), [vé đã che QR/mã](round10/guest-ticket.png), [kết quả](round10/guest-results.json) |
| Guest hủy | Vòng 10 HTTP 200 sau OTP, [ảnh](round10/guest-cancelled.png), [kết quả](round10/guest-results.json) |
| Customer phim → rạp/ngày/suất | [Danh sách](customer-movies.png), [chi tiết](customer-movie.png), [suất](customer-showtime.png) |
| Customer ghế → combo → thanh toán success | [Ghế](customer-seat.png), [combo](customer-combo.png), [payment](customer-payment.png), [xác nhận](customer-success.png) |
| Customer history/detail | [History](customer-history.png), [Detail](customer-detail.png) |
| Customer hủy | Vòng 8b [hộp xác nhận](customer-cancel-confirm.png), sau đó timeout ([log](cancel-results.json)). Vòng 10 HTTP 200, [ảnh hoàn tiền](round10/customer-cancelled.png), [kết quả](round10/results.json); Mailpit ghi hai thư tổng cộng qua hai SHA. |

[Lượt chụp đầu](results.json), [lượt Customer success và Guest failed](buy-results.json), [lượt Guest success](guest-success-results.json). Source script đã bỏ đường dẫn máy và lấy đường dẫn/credentials qua biến môi trường: [chụp](capture-round8b.mjs), [đặt vé](buy-round8b.mjs), [hủy](cancel-round8b.mjs). Lượt Guest success dùng biến thể script đặt vé; xem tên ảnh thực tế ở bảng trên.

[Bản đồ 6 AC và acceptance bổ sung](../acceptance-map.md) phân biệt test lịch sử, việc còn thiếu và owner. Video năm flow chưa có/chưa xác minh – owner D; báo cáo tổng hợp chưa xác minh – owner B; Project links và sign-off liên vai trò chưa xác minh – owner A/D; các bản nháp 06/07/08 là ghi chú tham khảo trong repo; staging HTTPS chưa xác minh – owner D. Không đóng #46 chỉ từ tài liệu này.


## Vòng 10 — SHA `b603509c`

[Log, lệnh, các lần lỗi và cleanup](round10/run.txt); [kết quả Customer #179](round10/results-179.json); [script Guest](round10/guest.mjs), [script Customer](round10/customer-cancel.mjs). Guest checkout xác nhận ([ảnh](round10/guest-confirmation.png)), tra cứu qua OTP Mailpit, có QR được che và hủy HTTP 200. Customer hủy HTTP 200, giao diện xác nhận hoàn tiền; 65 giây là timeout chờ tối đa, không phải thời gian đo. Các ảnh che input, mã và QR. [4F](round10/round4f-business.json) ghi Guest 409 `SEAT_ALREADY_HELD` khi Customer giữ ghế; ảnh payment failed vòng 8b ở bảng trên. Không chứng minh toàn bộ integrated acceptance #46: video năm flow và public HTTPS chưa có/chưa xác minh – owner D; báo cáo tổng hợp chưa xác minh – owner B; sign-off chung chưa xác minh – owner A/D; các bản nháp 06/07/08 là ghi chú tham khảo trong repo.
