# S-04 — ảnh UI vòng 8b

Ngày 20/12/2026, Chrome headless 1280×850, dữ liệu tổng hợp trên PostgreSQL/Mailpit và Core/Payment/Notification/Vite local, source ứng dụng `dcd6473bed043b3d67faa3ad50dc298b3a4c7148` từ [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179). HEAD tài liệu #184 là `ed26b4e9436d4549eb5b4fca5df0082ca2abb968`: backend tree giống, frontend khác ba file Account (`BookingDetailPage.jsx`, `BookingHistoryPage.jsx`, `BookingPages.test.jsx`). Ảnh Customer History/Detail thể hiện source #179, không xác nhận HEAD #184. Ảnh được chụp với input che kín, không chụp OTP, token hoặc QR; mã đặt vé là dữ liệu tổng hợp của lần chạy cô lập. Ảnh là minh chứng UI tại từng bước, không chứng minh đầy đủ các invariant backend hay nghiệm thu issue.

| Cảnh | Evidence và giới hạn |
| --- | --- |
| Guest phim → rạp/ngày/suất | [Danh sách](guest-movies.png), [chi tiết](guest-movie.png), [suất](guest-showtime.png) |
| Guest ghế → combo → thanh toán | [Ghế](guest-seat.png), [combo](guest-combo.png), [payment](guest-payment.png) |
| Guest success / failed | [Success](guest-success-success.png), [failed](guest-failed.png); là hai lượt đặt riêng |
| Guest tra cứu | [Form tra cứu](guest-lookup.png); chưa chụp OTP hay vé/QR, chưa xác minh luồng tra cứu đầy đủ |
| Guest hủy | Chưa chụp/kiểm; cần luồng OTP – owner A |
| Customer phim → rạp/ngày/suất | [Danh sách](customer-movies.png), [chi tiết](customer-movie.png), [suất](customer-showtime.png) |
| Customer ghế → combo → thanh toán success | [Ghế](customer-seat.png), [combo](customer-combo.png), [payment](customer-payment.png), [xác nhận](customer-success.png) |
| Customer history/detail | [History](customer-history.png), [Detail](customer-detail.png) |
| Customer hủy | [Hộp xác nhận](customer-cancel-confirm.png). Sau click, script chờ thông báo hoàn tiền bị timeout; chưa xác minh kết quả hủy/refund, không claim thành công. [Log máy đọc](cancel-results.json). |

[Lượt chụp đầu](results.json), [lượt Customer success và Guest failed](buy-results.json), [lượt Guest success](guest-success-results.json). Source script đã bỏ đường dẫn máy và lấy đường dẫn/credentials qua biến môi trường: [chụp](capture-round8b.mjs), [đặt vé](buy-round8b.mjs), [hủy](cancel-round8b.mjs). Lượt Guest success dùng biến thể script đặt vé; xem tên ảnh thực tế ở bảng trên.

[Bản đồ 6 AC và acceptance bổ sung](../acceptance-map.md) phân biệt test lịch sử, việc còn thiếu và owner. Video năm flow chưa có/chưa xác minh – owner D; báo cáo tổng hợp chưa xác minh – owner B; Google Docs tab 06/07/08, Project links và sign-off liên vai trò chưa xác minh – owner A/D; staging HTTPS chưa xác minh – owner D. Không đóng #46 chỉ từ tài liệu này.
