# C-10 — Customer/Guest Booking Cancellation

**Issue:** #120. **Dependencies:** #29, #31, #37, #38, #39, #41, #42, #46.

## Hợp đồng vận hành

- Public endpoint: `POST /api/v1/bookings/:id/cancel`, luôn `Cache-Control: no-store`.
- Customer dùng JWT và được kiểm tra ownership trực tiếp trên `bookings.user_id`.
- Guest gửi `{ lookupId, code }` trực tiếp. Mã booking/email không phải bằng chứng sở hữu.
  Booking phải có `user_id IS NULL`; OTP phải trùng booking và Guest email, còn hiệu lực,
  chưa dùng và chưa vượt 5 lần thử. Rate limit xác minh dùng cùng khóa HMAC bền vững của D-06.
- Booking phải `confirmed`, còn ít nhất 120 phút tới suất chiếu và mọi Ticket còn `valid`.
- Không tự động áp dụng policy mới; hoàn 100% số tiền booking theo hợp đồng hiện tại.

## Transaction và race safety

1. Transaction đầu khóa Booking, kiểm tra actor/Guest OTP và policy.
2. Sau đó khóa Ticket theo `ticket.id`, tạo/cập nhật durable
   `booking_cancellation_intents` với key ổn định `refund:<paymentId>`.
3. OTP Guest hợp lệ chỉ được consume cùng commit intent. Transaction network không được mở.
4. Core gọi internal refund của Payment Service ngoài transaction bằng chính key đó.
5. `202 refund_pending` không đổi Booking/Payment/Ticket/Seat trong Core. Timeout/lost
   response không được hiểu là refund failure.
   Worker 5 giây của Core quét các intent đến hạn, gọi refund lại bằng đúng key và
   chỉ hoàn tất khi Payment DB đã phản ánh `refunded`.
6. Chỉ explicit `422 REFUND_FAILED` mới đánh dấu intent `failed`; trạng thái này terminal,
   Booking/Payment/Ticket giữ nguyên và check-in được mở lại.
7. Refund `refunded` được xác nhận rồi mới khóa lại Booking → Ticket → Seat và commit
   Booking/Ticket/Seat/intent trong một transaction. Payment Service là bên sở hữu và
   đã chuyển `payments.status = refunded`; Core không ghi đè dữ liệu Payment-owned.

Cancellation và D-07 check-in cùng khóa Booking trước Ticket. Vì vậy chỉ một bên thắng:
cancellation tạo pending intent và chặn check-in, hoặc check-in chuyển Ticket sang
`used` và cancellation nhận `TICKET_ALREADY_CHECKED_IN`.

## Notification

Khi completion transaction thành công, intent lưu durable:

- `notification_idempotency_key = cancellation:<intentId>`
- `notification_status = pending`
- `notification_attempts`
- `notification_sent_at`

Core ưu tiên `POST /internal/v1/notifications/send-cancellation` tới
`D11_NOTIFICATION_URL`, giữ stable internal event ID của intent. Nếu URL
Notification chưa được cấu hình, triển khai hiện tại dùng SMTP module local của Core
với cùng stable Message-ID. SMTP/Notification lỗi chỉ giữ pending để request hoàn tất
tiếp theo retry; không đảo trạng thái hủy/refund.

## Frontend

- Customer: `/bookings` tải lịch sử thật từ `/api/v1/bookings/me`, hiển thị điều kiện,
  xác nhận, trạng thái 202 và retry.
- Guest: sau lookup OTP để xem vé, Ticket detail yêu cầu một challenge OTP mới dành riêng
  cho hủy và gửi trực tiếp tới cancellation endpoint. 202 vẫn giữ QR hợp lệ và thông báo
  "đang chờ"; giao diện chỉ bỏ QR sau phản hồi 200 đã xác nhận refund.

## Tài liệu bàn giao Google Docs

Nội dung cần cập nhật:

- **Tab 04 – Authentication & Security:** ownership, Guest OTP, no-store, rate limits.
- **Tab 06 – Booking & Payment Flow:** 120-minute policy, durable intent, refund outcomes.
- **Tab 07 – Ticketing & Check-in:** shared lock order, Ticket/Seat cancellation race.
- **Tab 08 – Testing & Coverage:** các case và kết quả trong `docs/testing.md`.
- **Tab 11 – Git History & Contributions:** PR, các issue liên quan và commit cuối.

## Kết quả validation

Xem phần C-10 trong `docs/testing.md`. PostgreSQL/Playwright chỉ được đánh dấu PASS khi
đã chạy trên môi trường `cinema_test` và browser thật; không suy luận từ unit test.
