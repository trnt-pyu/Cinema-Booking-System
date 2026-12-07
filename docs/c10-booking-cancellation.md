# C-10 — Customer/Guest Booking Cancellation

**Issue:** #120. **Dependencies:** #29, #31, #37, #38, #39, #41, #42, #46.

## Hợp đồng vận hành

- Public endpoint: `POST /api/v1/bookings/:id/cancel`, luôn `Cache-Control: no-store`.
- Cancellation giới hạn 20 request/phút cho mỗi IP và mỗi process trước authorization;
  vượt giới hạn trả `429 RATE_LIMITED` và `Retry-After`. Quota này bổ sung limiter Core
  và giới hạn OTP Guest D-06, không thay thế shared store cho triển khai nhiều instance.
- Customer dùng JWT và được kiểm tra ownership trực tiếp trên `bookings.user_id`.
- Guest gửi `{ lookupId, code }` trực tiếp. Mã booking/email không phải bằng chứng sở hữu.
  Booking phải có `user_id IS NULL`; OTP phải trùng booking và Guest email, còn hiệu lực
  và chưa vượt 5 lần thử. OTP đã tiêu thụ chỉ được replay cho đúng cancellation intent
  đã bind và chỉ đến hạn gốc 10 phút; hết hạn cần xin OTP mới. Rate limit xác minh dùng
  cùng khóa HMAC bền vững của D-06.
- Booking phải `confirmed`, còn ít nhất 120 phút tới suất chiếu và mọi Ticket còn `valid`.
- Không tự động áp dụng policy mới; hoàn 100% số tiền booking theo hợp đồng hiện tại.

## Transaction và race safety

1. Transaction đầu khóa Booking, kiểm tra actor/Guest OTP và policy.
2. Sau đó khóa Ticket theo `ticket.id`, tạo/cập nhật durable
   `booking_cancellation_intents` với key ổn định `refund:<paymentId>`.
3. OTP Guest hợp lệ chỉ được consume cùng commit intent. Transaction network không được mở.
4. Core gọi internal refund của Payment Service ngoài transaction bằng chính key đó.
   Request dùng adapter D-12 Ed25519 (`X-Internal-Service-Token`, scope
   `payment:refund`) đồng thời với internal API key.
5. `202 refund_pending` không đổi Booking/Payment/Ticket/Seat trong Core. Timeout/lost
   response không được hiểu là refund failure. Core worker quét mỗi 5 giây; mỗi intent
   được lên lịch lại độc lập với backoff 10, 20, 40, 80, 160, tối đa 300 giây và dùng
   cùng key. Lỗi một intent không dừng batch; refund và notification chạy độc lập.
6. Chỉ explicit `422 REFUND_FAILED` mới đánh dấu intent `failed`; trạng thái này terminal,
   Booking/Payment/Ticket giữ nguyên và check-in được mở lại.
7. Refund `refunded` được xác nhận rồi mới khóa lại Booking → Ticket → Seat và commit
   Booking/Ticket/Seat/intent trong một transaction. Payment Service là bên sở hữu và
   đã chuyển `payments.status = refunded`; Core không ghi đè dữ liệu Payment-owned.

Cancellation và D-07 check-in cùng khóa Booking trước Ticket. Vì vậy chỉ một bên thắng:
cancellation tạo pending intent và chặn check-in, hoặc check-in chuyển Ticket sang
`used` và cancellation nhận `TICKET_ALREADY_CHECKED_IN`.

Core hiện vẫn đọc trực tiếp bảng `payments` trong shared database để chọn payment;
Payment Service sở hữu dữ liệu và Core không ghi bảng này. Đây là giới hạn kiến trúc
chờ phối hợp D-12 Phase 3, không phải ranh giới dữ liệu độc lập; không tự thu hồi quyền DB.
Regression C-10 có kiểm tra mất response sau refund qua Payment HTTP xác thực thực và
PostgreSQL dùng chung; kiểm thử này không chứng minh restricted runtime roles. Hướng
Payment-owned và các cổng còn chờ review được ghi tại [ADR-016](decisions.md).

## Notification

Khi completion transaction thành công, intent lưu durable:

- `notification_idempotency_key = cancellation:<intentId>`
- `notification_status = pending`
- `notification_attempts`
- `notification_sent_at`

Tạm thời, nếu `NOTIFICATION_SERVICE_URL` được cấu hình, Core không gọi endpoint cũ chỉ
có API key và không fallback SMTP; notification giữ `pending`, có cảnh báo trong log.
Nếu URL không được cấu hình và SMTP local sẵn sàng, Core atomically claim `pending`
thành `processing` trước một lần gửi sau commit. SMTP xác nhận thì chuyển `sent`;
lỗi có thể mơ hồ chuyển `unknown`. Crash hoặc lỗi ghi sau gửi có thể để `processing`.
Worker chỉ xử lý `pending`, không tự gửi lại `processing`/`unknown`; cần đối soát
thủ công trước khi quyết định xử lý. Message-ID ổn định không đảm bảo SMTP deduplication.
Lịch recovery có backoff bền vững riêng; nó không cho phép retry kết quả SMTP mơ hồ.
Migration chuyển các `pending` đã từng thử gửi sang `unknown` để tránh gửi trùng.
Điều này ưu tiên tránh email trùng nhưng có thể bỏ sót email.
Trước migration phải dừng toàn bộ Core/worker phiên bản cũ và chờ các lần gửi đang
chạy kết thúc; không triển khai xen kẽ với code cũ vì code cũ không claim trước SMTP.

Receiver/client D-11 #145 đã merge, nhưng caller cancellation còn chờ phối hợp hợp đồng:
client ký Ed25519, HMAC raw body,
timestamp, UUID event ID bền vững, correlation, receipt/replay và đối soát kết quả mơ hồ.
Không coi SMTP fallback hay CI xanh là nghiệm thu D-11 hoặc E2E; giữ #120 mở cho đến
khi có bằng chứng Notification và E2E theo review.

## Frontend

- Customer: API hủy vẫn hỗ trợ Customer có JWT và kiểm tra ownership. Giao diện
  cancellation được tách sang follow-up tích hợp với lịch sử/chi tiết A-11 #147 tại
  `/account/bookings`; không triển khai trang lịch sử thứ hai trong PR này.
- Guest: sau lookup OTP để xem vé, Ticket detail yêu cầu một challenge OTP mới dành riêng
  cho hủy và gửi trực tiếp tới cancellation endpoint. 202 vẫn giữ QR hợp lệ và thông báo
  "đang chờ"; giao diện giữ form để nhập lại OTP đã bind hoặc xin OTP mới khi hết hạn,
  kể cả khi đã vào khung 120 phút sau khi tạo intent. Nếu worker hoàn tất trước khi
  Guest xin mã mới, lookup request vẫn cấp challenge cho Guest booking đã hủy có intent
  completed; challenge đó chỉ dùng để xác nhận cancellation, không khôi phục QR.
  UI chỉ bỏ QR sau phản hồi 200 đã xác nhận refund.

## Nội dung cập nhật Google Docs

Copy phần dưới đây vào cuối tab tương ứng. Không ghi PASS cho PostgreSQL/Playwright/
Mailpit cho đến khi có evidence thật.

### Tab 04 — Authentication & Security

#### C-10 — Phân quyền Customer/Guest khi hủy booking

- Endpoint: `POST /api/v1/bookings/:id/cancel`; mọi response áp dụng
  `Cache-Control: no-store`.
- **Customer:** bắt buộc Bearer JWT. Backend xác minh trực tiếp
  `bookings.user_id = authenticated userId`; không tin booking ID client gửi làm
  bằng chứng sở hữu. JWT sai/hết hạn trả `401`.
- **Guest:** chỉ hủy được booking có `user_id IS NULL`. Client gửi trực tiếp
  `{ lookupId, code }`; `referenceCode` hoặc email đơn lẻ không cấp quyền.
- Guest OTP tái sử dụng hợp đồng D-06: challenge phải khớp booking và
  `guest_email`, dùng HMAC-SHA256/constant-time comparison, tối đa 5 lần thử,
  chưa dùng và chưa hết hạn. OTP sai vẫn được ghi bền vững trong DB.
- OTP hợp lệ chỉ được tiêu thụ cùng transaction tạo cancellation intent. OTP đã dùng
  cho `/tickets/lookup/verify` không thể tái sử dụng để hủy. OTP đã bind chỉ replay
  cho cùng intent trước `expires_at`; sau đó cần challenge mới.
- Rate limit: 25 lần xác minh/IP và 7 lần/challenge trong 15 phút; key lưu dưới dạng
  HMAC hash, không lưu IP/email thô.
- Các mã lỗi bảo mật chính: `400 VALIDATION_ERROR`/`INVALID_OR_EXPIRED_CODE`,
  `403 INVALID_BOOKING_ACCESS`, `429 RATE_LIMITED`, `503 CANCELLATION_UNAVAILABLE`.
- Không ghi log body, OTP, JWT, internal key hoặc payment provider response thô.

### Tab 06 — Booking & Payment Flow

#### C-10 — Customer/Guest Cancellation và Idempotent Refund

**Điều kiện hủy**

- Booking phải `confirmed`.
- Mọi Ticket của booking phải `valid`; Ticket `used` hoặc `cancelled` bị từ chối.
- Suất chiếu còn ít nhất 120 phút: nhỏ hơn 120 phút trả
  `422 CANCELLATION_TOO_CLOSE`.
- Chính sách hiện tại hoàn 100% số tiền booking, không áp dụng rule mới ngoài hợp
  đồng đã thống nhất.

**Luồng xử lý**

1. Khóa Booking, kiểm tra quyền/OTP/policy và khóa Ticket theo `ticket.id`.
2. Lưu durable cancellation intent trước network call với
   `refund:<paymentId>` là idempotency key ổn định.
3. Commit transaction rồi gọi
   `POST /internal/v1/payments/refund` ngoài transaction.
4. Timeout/lost response/HTTP chưa xác định giữ intent `refund_pending` và trả
   `202`; không suy luận refund thất bại.
5. Retry/reconciliation luôn dùng cùng key. Payment Service chịu trách nhiệm không
   tạo refund thứ hai.
6. Chỉ explicit `422 REFUND_FAILED` chuyển intent sang terminal `failed`; Booking
   `confirmed`, Payment `succeeded`, Ticket `valid`, Seat `sold`.
7. Chỉ sau khi refund được xác nhận mới khóa lại Booking → Ticket → Seat và commit
   Booking `cancelled`, Ticket `cancelled`, Seat `available`, intent `completed`.

**Response**

- `202 refund_pending`: chưa hủy Booking/giải phóng ghế; UI không báo thành công.
- `200 cancelled`: refund đã được xác nhận, Core resources đã hoàn tất atomically.

**Data ownership**

Payment Service là service sở hữu bảng `payments` và commit `payments.refunded`
trước phản hồi. Core không sửa trực tiếp Payment-owned state trong transaction hoàn
tất cancellation.

### Tab 07 — Ticketing & Check-in

#### C-10 — Tích hợp Cancellation Guard với D-07

- Cancellation và Check-in dùng cùng thứ tự khóa: **Booking trước, sau đó Ticket
  theo `ticket.id` tăng dần**.
- Không sử dụng trạng thái Ticket đọc trước lock để quyết định; service đọc lại
  trạng thái sau khi lấy lock.
- Nếu cancellation thắng: intent `refund_pending`/`refunded` chặn check-in bằng
  `409 CANCELLATION_IN_PROGRESS`.
- Nếu check-in thắng: Ticket chuyển `valid -> used`; cancellation sau đó trả
  `409 TICKET_ALREADY_CHECKED_IN`, không tạo intent.
- Intent `failed` không chặn check-in vì refund đã được provider từ chối dứt khoát.
- Intent `completed` không thể check-in qua Booking/Ticket đã `cancelled`.
- Completion hủy mọi Ticket hợp lệ và giải phóng đúng các `showtime_seats` thuộc
  booking. Không tạo ticket mới/duplicate và không để cùng một Ticket vừa `used`
  vừa `cancelled`.
- Guest lookup/QR rotation không tự động bỏ guard; guard chỉ thuộc check-in và
  cancellation transaction theo D-07 contract.

#### Notification sau cancellation

- Chỉ gửi sau khi completion transaction thành công.
- Durable notification key: `cancellation:<intentId>`.
- SMTP local chỉ gửi sau atomic claim; không tự retry khi kết quả chưa rõ.
- Endpoint Notification cũ bị chặn tới khi tích hợp signed client/receipt D-11.
- Lỗi notification không đảo trạng thái cancellation/refund; `processing`/`unknown`
  cần đối soát thủ công, không đảm bảo email được giao.

### Tab 08 — Testing & Coverage

#### C-10 — Ma trận kiểm thử và evidence

| Phạm vi | Kết quả hiện tại |
|---|---|
| Customer hủy booking của mình | Có unit/route coverage; PostgreSQL scenario đã bổ sung |
| Customer hủy booking của người khác | Có test contract `403 INVALID_BOOKING_ACCESS` |
| Guest OTP đúng/sai/hết hạn/đã dùng | Có service/integration scenario và policy test |
| Trước 120 phút / dưới 120 phút | Có integration scenario |
| Ticket đã check-in | Có integration scenario |
| Request lặp/concurrent cancellation | Có integration scenario dùng cùng refund key |
| Cancellation vs Staff check-in | Có PostgreSQL concurrency test: đúng một bên thắng |
| Refund success/pending/failure | Có unit/integration scenario |
| Lost response | Giữ `refund_pending`, retry cùng idempotency key |
| Booking/Payment/Ticket/Seat consistency | Có integration assertion |
| Notification/Mailpit | Atomic claim SMTP tạm thời; D-11 receipt và Mailpit business flow chưa được nghiệm thu |
| Playwright E2E | Chưa chạy |

**Evidence lịch sử, không áp dụng cho candidate mới**

- Backend Vitest: **375/375 PASS**.
- Frontend Vitest: **181/181 PASS**.
- Backend lint: **0 errors**, 3 warnings có sẵn trong `backend/coverage/`.
- Frontend lint: **PASS**.
- Frontend production build: **PASS**.

**Giới hạn của evidence lịch sử trên**

- PostgreSQL integration chưa thực thi trong lần chạy lịch sử đó.
- Playwright Customer/Guest E2E và Mailpit receipt chưa thực thi.
- File kiểm thử đã tạo:
  `backend/tests/integration/booking.cancellation-check.mjs`.

### Tab 11 — Git History & Contributions

#### C-10 — Booking Cancellation with Idempotent Refund

- **Issue:** #120.
- **Branch:** `feat/C-10-booking-cancellation-refund`.
- **Commit title đề xuất:**
  `feat(C-10): implement idempotent booking cancellation and refund`
- **PR title đề xuất:**
  `feat(C-10): implement customer and guest booking cancellation with idempotent refund`
- **Dependencies/related:** #27, #28, #29, #31, #32, #37, #38, #39, #41, #42, #46.
- **Phạm vi đóng góp:** backend cancellation API/service, refund client, notification
  retry state, migration, regression/integration tests, Guest UI, OpenAPI,
  API Contract, Database/Deployment/Testing docs.
- **Trạng thái Git:** implementation đã thay đổi trên working tree; theo yêu cầu
  issue, phiên làm việc này **không commit/push**.
- **PR:** #143; giữ #120 mở và cập nhật evidence theo candidate cuối cùng.

## Kết quả validation

Xem phần C-10 trong `docs/testing.md`. PostgreSQL/Playwright chỉ được đánh dấu PASS khi
đã chạy trên môi trường `cinema_test` và browser thật; không suy luận từ unit test.
