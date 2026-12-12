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
   Worker 5 giây của Core claim nguyên tử các intent đến hạn (kể cả `refunded`
   hoặc lịch cũ null), gọi refund lại bằng đúng key và chỉ hoàn tất khi Payment DB
   đã phản ánh `refunded`. Retry có backoff tối đa 300 giây; lỗi một intent không
   ngăn các intent khác.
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
- snapshot payload, transport và claim token khi bắt đầu gửi; payload gồm email,
  mã booking, tên phim, số tiền refund thực tế và `completed_at`. Snapshot được giữ
  trong DB cùng intent và cần áp dụng chính sách truy cập/lưu giữ dữ liệu cá nhân.

Core ưu tiên `POST /internal/v1/notifications/send-cancellation` tới
`D11_NOTIFICATION_URL` qua adapter tại composition root, dùng UUID intent làm event ID
và giữ correlation của request. Cấu hình D11 một phần bị từ chối, không fallback SMTP;
`NOTIFICATION_SERVICE_URL` cũ không được hỗ trợ và phải đổi sang cấu hình D11 đầy đủ.
Khi không cấu hình D11, Core có thể dùng SMTP local. Worker notification độc lập với
refund, claim nguyên tử và có fencing token; lỗi gửi không đảo trạng thái hủy/refund.

SMTP với kết quả không rõ, kể cả `processing` bị gián đoạn, được cách ly `unknown`
và không tự gửi lại. REST chỉ retry lỗi chưa xác nhận hoặc rate limit, tối đa 5 lần,
với cùng event ID và snapshot payload; các lỗi khác được cách ly. Receiver không bảo
đảm exactly-once. Thiếu dữ liệu bắt buộc, gồm email, cũng được cách ly chứ không giả
`sent`. Migration cách ly các attempt lịch sử không có payload/transport tin cậy;
rollback bị chặn khi còn outcome chưa rõ. Cần đối soát thủ công các trường hợp này.

Hai worker dừng và drain trước khi đóng DB. Restricted C10 vẫn bị chặn bởi quyền lock
Payment row; phần này không chứng minh D12/SOA rollout hay chấp nhận D11.

## Frontend

- Customer: lịch sử dùng `/account/bookings`; giao diện hủy Customer thuộc công việc A11
  riêng, không được khẳng định đã hoàn tất ở đây.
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
Với root Compose và Notification overlay **cô lập**, có thể chạy
`docker compose -f docker-compose.yml -f docker-compose.notification.yml exec -T -e C10_QA_ONLY=1 backend node scripts/c10-compose-smoke.mjs`
để kiểm tra email cancellation success, pending, failed và replay qua Mailpit.
