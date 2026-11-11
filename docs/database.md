# Database – Migration phác thảo D1–D4

Migration sơ khởi chia theo role, chạy theo thứ tự:

1. `001_auth_cinema`: users, cinemas, rooms, seats.
2. `002_movie_showtime`: movies, showtimes, prices.
3. `003_booking`: showtime_seats, bookings, booking_seats, products, booking_items, payments.
4. `004_ticket`: tickets, ticket_checkins.

Các bảng và quan hệ đã có **chỉ ở mức khởi tạo**, chưa phản ánh đầy đủ yêu cầu nghiệp vụ. Không tự sửa migration đã chạy trên DB chung; sau D4 nên tạo migration mới cho thay đổi schema.

## Các điểm còn phải thiết kế

- Khóa chống trùng ghế theo showtime và transaction giữ ghế; phải bảo vệ cả lúc hết hạn/cancel/payment.
- Ràng buộc suất chiếu không trùng trong cùng phòng.
- Đặc tả ghế đôi, giá vé và snapshot khi mua.
- Account verification, refresh token sessions, index cho email/booking lookup.
- Ràng buộc không ghi hai vé cho cùng một booking_seat, trạng thái QR và check-in.
- Timezone và quy tắc tính tiền VND.

## Lệnh

`cd backend && npm run db:migrate && npm run db:seed`

Các seed đều là dữ liệu **giả**. Xem `db/seeds/00_demo_catalog.cjs`.
