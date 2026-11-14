# Database – Kiến Trúc Dữ Liệu & Migration

Migration chia theo role, chạy theo thứ tự:

1. `001_auth_cinema`: users, cinemas, rooms, seats. (Role A)
2. `002_movie_showtime`: movies, showtimes, prices. (Role B)
3. `003_booking`: showtime_seats, bookings, booking_seats, products, booking_items, payments. (Role C)
4. `004_ticket`: tickets, ticket_checkins. (Role D)
5. `20261114000100_enhance_movie_showtime`: Mở rộng trường chi tiết Movie, Showtime cleaning buffer và Price timestamps. (Role B)

## 1. Thiết Kế Chi Tiết Module Movie, Showtime & Pricing (Role B)

### 1.1. Bảng `movies`
Lưu trữ danh mục phim chiếu rạp.
- `id` (UUID, Primary Key, default `gen_random_uuid()`)
- `title` (VARCHAR(255), NOT NULL): Tên phim.
- `duration_minutes` (INTEGER, NOT NULL): Thời lượng phim (phút).
- `poster_url` (VARCHAR(1000)): Đường dẫn ảnh áp-phích / poster.
- `description` (TEXT): Tóm tắt nội dung phim.
- `genre` (VARCHAR(150)): Thể loại phim (Hành động, Hài, Hoạt hình...).
- `director` (VARCHAR(255)): Đạo diễn.
- `cast` (TEXT): Danh sách diễn viên chính.
- `release_date` (DATE): Ngày công chiếu.
- `rating` (VARCHAR(20), DEFAULT 'P'): Phân loại khán giả (`P` - Phổ biến, `K` - Dưới 13 kèm người lớn, `T13` - 13+, `T16` - 16+, `T18` - 18+, `C` - Cấm phổ biến).
- `format` (VARCHAR(50), DEFAULT '2D'): Định dạng (`2D`, `3D`, `IMAX`, `4DX`).
- `language` (VARCHAR(100)): Ngôn ngữ (Lồng tiếng, Phụ đề Tiếng Việt).
- `trailer_url` (VARCHAR(1000)): Link trailer YouTube.
- `status` (VARCHAR(30), NOT NULL, DEFAULT 'now_showing'): Trạng thái phát hành (`now_showing`, `coming_soon`, `ended`).
- `created_at`, `updated_at`: Timestamps.

### 1.2. Bảng `showtimes`
Lưu trữ lịch chiếu của phim tại các phòng chiếu cụ thể.
- `id` (UUID, Primary Key, default `gen_random_uuid()`)
- `movie_id` (UUID, NOT NULL, FK -> `movies.id` ON DELETE RESTRICT)
- `room_id` (UUID, NOT NULL, FK -> `rooms.id` ON DELETE RESTRICT)
- `starts_at` (TIMESTAMPTZ, NOT NULL): Thời điểm bắt đầu (chuẩn ISO 8601, múi giờ Asia/Ho_Chi_Minh).
- `ends_at` (TIMESTAMPTZ, NOT NULL): Thời điểm kết thúc = `starts_at` + `duration_minutes`.
- `cleaning_buffer_minutes` (INTEGER, NOT NULL, DEFAULT 15): Thời gian dọn phòng/nghỉ giữa 2 suất chiếu liên tiếp.
- `status` (VARCHAR(20), NOT NULL, DEFAULT 'draft'): Trạng thái suất chiếu (`draft` -> `on_sale` -> `started` -> `completed`).
- `created_at`, `updated_at`: Timestamps.
- **Index:** `(room_id, starts_at)` phục vụ truy vấn lịch phòng chiếu nhanh và kiểm tra xung đột.

### 1.3. Bảng `prices`
Quy định mức giá vé theo loại ghế cho từng suất chiếu.
- `id` (UUID, Primary Key, default `gen_random_uuid()`)
- `showtime_id` (UUID, NOT NULL, FK -> `showtimes.id` ON DELETE CASCADE)
- `seat_type` (VARCHAR(20), NOT NULL): Phù hợp định nghĩa loại ghế của Role A (`standard`, `vip`, `couple`).
- `amount_vnd` (INTEGER, NOT NULL): Giá vé tính theo đơn vị VND (e.g. 75000, 95000, 160000).
- `created_at`, `updated_at`: Timestamps.
- **Unique Constraint:** `(showtime_id, seat_type)` bảo đảm mỗi loại ghế trong 1 suất chiếu chỉ có 1 mức giá duy nhất.

### 1.4. Quy Tắc Kiểm Tra Trùng Lịch Chiếu Cùng Phòng (Overlap Conflict Validation)
Hai suất chiếu $A$ và $B$ trong cùng một phòng (`room_id`) bị xung đột nếu khoảng thời gian sử dụng phòng giao nhau:
Khoảng sử dụng phòng của suất $S$: $[S.starts\_at,\ S.ends\_at + S.cleaning\_buffer\_minutes]$.
Điều kiện trùng lặp giữa suất mới và suất đã có:
$$S_{new}.starts\_at < S_{existing}.ends\_at + buffer \quad \text{AND} \quad S_{new}.ends\_at + buffer > S_{existing}.starts\_at$$
Backend sẽ từ chối tạo/cập nhật suất chiếu với mã lỗi `HTTP 409 Conflict` kèm thông tin suất chiếu gây trùng lặp.

---

## 2. Các điểm còn phải thiết kế (Module khác)

- Khóa chống trùng ghế theo showtime và transaction giữ ghế; phải bảo vệ cả lúc hết hạn/cancel/payment (Role C).
- Snapshot giá khi mua vào `booking_seats.unit_price_vnd` (Role C).
- Account verification, refresh token sessions, index cho email/booking lookup (Role A).
- Ràng buộc không ghi hai vé cho cùng một booking_seat, trạng thái QR và check-in (Role D).
- Timezone Asia/Ho_Chi_Minh và quy tắc tiền tệ VND.

## 3. Lệnh Thao Tác

`cd backend && npm run db:migrate && npm run db:seed`
