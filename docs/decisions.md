# Project Decisions, Definition of Done & Risks

**Dự án:** Cinema Ticket Booking System  
**Issue liên quan:** S-01 (#43), S-02 (#44)  
**Trạng thái:** Đã thống nhất thiết kế kiến trúc và thông số nghiệp vụ (S-02).

---

## 1. Nguyên tắc ghi nhận quyết định

Phân biệt ba trạng thái:

- **Theo đề bài:** Yêu cầu đã được giảng viên quy định, nhóm phải tuân thủ.
- **Đang sử dụng trong Foundation:** Đã có trong mã nguồn ban đầu, chưa đồng nghĩa với việc hoàn thành toàn bộ nghiệp vụ.
- **Đã thống nhất (S-02):** Đã thống nhất phương án thiết kế, ranh giới dịch vụ và thông số chi tiết giữa các thành viên.

Một quyết định chỉ được đánh dấu đã thống nhất khi các owner liên quan xác nhận và tài liệu/mã nguồn được cập nhật tương ứng.

---

## 2. Các quyết định và quy ước kỹ thuật

Các trạng thái review và rollout trong bảng ADR cùng mục rủi ro bên dưới giữ nguyên theo thời điểm ghi; không dùng chúng làm trạng thái PR hiện tại. Xem [register S-07](d13-requirements-traceability.md) và [audit ADR](evidence/S-07/audit-2026-12-20/adr-readme-release.md) cho giới hạn đối chiếu mới.

| Mã | Nội dung | Trạng thái |
|---|---|---|
| ADR-001 | React 19 SPA, Vite, JavaScript/JSX; không sử dụng Next.js cho giao diện chính | Theo đề bài |
| ADR-002 | React Router 8 Data Router, TanStack Query 5; Context/useReducer cho luồng state phù hợp | Đã thống nhất (S-02); Foundation đã có router/query cơ bản |
| ADR-003 | Tailwind CSS 4, shadcn/ui, bộ component chung; PublicLayout/DashboardLayout | Đã thống nhất (S-02); B-02 đã hoàn thiện layout và router |
| ADR-004 | Backend Node.js 22 LTS trở lên, Express 5, REST JSON; API được mô tả bằng OpenAPI 3.1 | Theo đề bài |
| ADR-005 | Hệ thống chia thành ba dịch vụ Express: `core-service` (3000), `payment-service` (3001) và `notification-service` (3002) | Đã thống nhất (S-02); đã chốt ranh giới và giao tiếp nội bộ |
| ADR-006 | PostgreSQL 17, Knex 3 cho migration/seed; giao tiếp DB qua backend | Theo đề bài và Foundation |
| ADR-007 | Tài liệu API dùng chung, thống nhất tên trường, HTTP status và định dạng lỗi | Đã thống nhất (S-02); chuẩn hóa `/api/v1/*` và `/internal/v1/*` |
| ADR-008 | JWT (Access 15m, Refresh 7d có rotation), RBAC và kiểm tra phạm vi cụm rạp ở server | Đã thống nhất (S-02) |
| ADR-009 | Chống đặt trùng ghế bằng transaction/kiểm tra nguyên tử tại DB; thời gian giữ ghế 10 phút; ghế đôi bán theo cặp | Đã thống nhất (S-02) |
| ADR-010 | Payment Simulator tại payment-service (3001); yêu cầu Idempotency-Key; hủy vé trước $\ge$ 120 phút hoàn 100% | Đã thống nhất (S-02) |
| ADR-011 | Vé điện tử QR và Check-in đặt tại core-service (3000); gửi mail vé QR qua notification-service (3002) | Đã thống nhất (S-02) |
| ADR-012 | GitHub Issue → branch → Pull Request → review → CI → merge `main` | Đã áp dụng chuẩn mực trong `docs/contributing.md` |
| ADR-013 | Docker Compose cho môi trường tích hợp; GitHub Actions cho lint/test/build; cloud cho bản nộp | Theo đề bài |
| ADR-014 | Giao diện tiếng Việt, mã nguồn và dữ liệu API tiếng Anh; thời gian Asia/Ho_Chi_Minh, tiền VND | Theo đề bài |
| ADR-015 | Sử dụng `@radix-ui/react-dialog` cho Shared `Dialog` (`frontend/src/components/ui/dialog.jsx`) để chuẩn hóa focus trap, Escape, focus restoration và tên/mô tả truy cập, giữ nguyên API `open`/`onClose` và responsive 360px | Đã thống nhất giữa Role A, Role B và Role D (tích hợp tại PR #81 / #79) |
| ADR-016 | C-10: hợp đồng Payment-owned qua API nội bộ có xác thực thay cho Core khóa trực tiếp Payment | Đã triển khai sau feature gate; chờ review và nghiệm thu đầy đủ |
| ADR-017 | Băm mật khẩu: `bcrypt` cost 12 trên `base64(HMAC-SHA384(mật khẩu, AUTH_PASSWORD_PEPPER))`, lưu dạng `bcrypt-hmac-sha384$v1$<bcrypt>`; giữ hợp đồng mật khẩu 128 ký tự (không chuyển sang giới hạn 72 byte). Pepper ≥ 32 byte, nằm ngoài DB và Git, không dùng lại khóa JWT/OTP/ticket, chỉ Core cần. Hash cũ `scrypt$salt$hash` vẫn đăng nhập được và nâng cấp sau lần đăng nhập đúng (ghi có điều kiện); `AUTH_PASSWORD_HASH_WRITE=bcrypt` là cờ triển khai (đọc trước, ghi sau, mặc định tắt để rollback an toàn). Fail-closed khi thiếu pepper; email lạ và tài khoản scrypt/bcrypt đều chạy công việc kép nên cùng chi phí. Không dùng định dạng bcrypt-SHA-256 trước đó (chưa từng phát hành). `cookie-parser`, origin chuẩn duy nhất và module Zod dùng chung được Role D chấp thuận làm việc tiếp theo, chưa làm trong #167 | Quyết định của Role D (#158, comment 7657247489), Role A thực hiện trong #167; Role D phụ trách cấp secret Compose/Render/CI, chính sách xoay khóa và ảnh dự phòng đọc được bcrypt. Role B chấp nhận HMAC+pepper hoặc giới hạn 72 byte |

---

### ADR-016 — Ranh giới Payment cho C-10 (hướng được thống nhất có điều kiện)

- Luồng shared-DB cũ đọc `payments` và `createCancellationIntent` khóa hàng Payment; profile
  #156 cố ý từ chối khóa này. Luồng mới phía sau feature gate không dùng truy cập đó.
  Không cấp Core quyền UPDATE Payment và không bỏ khóa chỉ
  để qua kiểm thử. C-08 vẫn có read projection tạm thời riêng, chưa đạt REST-only.
- Hướng được chọn là hợp đồng trạng thái/refund do Payment sở hữu, qua API nội bộ xác
  thực theo D-12; Payment là nguồn thẩm quyền về payment và idempotency refund. Không
  coi snapshot trạng thái không có bảo đảm đồng bộ là tương đương khóa hiện tại.
- Role C/D đã thống nhất có điều kiện giao thức bền vững cho việc
  phối hợp trạng thái Payment với intent Core, xử lý crash/timeout ở từng bước,
  fencing và thu hồi hoặc khôi phục reservation mồ côi. Phải kiểm tra cả race với
  refund bồi hoàn của Payment, check-in và retry đồng thời; không giữ transaction
  database mở khi gọi mạng.
- Các cổng nghiệm thu gồm C-06/C-08/C-10 với Core và Payment dùng runtime roles thực,
  phủ nhận truy cập trái quyền, mất response sau refund, refund duy nhất theo
  `refund:<paymentId>`, reconciliation sau restart, và đúng trạng thái Booking/Ticket/Seat.
  FK `booking_cancellation_intents.payment_id` đã được bỏ bằng migration tiến,
  nhưng các FK khác vẫn dùng database chung; không khẳng định tách database.
- Chưa có approval PR, restricted C-10 đầy đủ hay cho phép chuyển deployment;
  giữ #122 mở và phối hợp trên #156.

#### Hướng triển khai

Role D đã thống nhất hướng có điều kiện tại
[review phối hợp](https://github.com/trnt-pyu/Cinema-Booking-System/pull/143#issuecomment-7589863571).
Đây không phải approval PR hay bằng chứng restricted C-10 đầy đủ. Hai operation
bên dưới và recovery đã được triển khai sau `C10_PAYMENT_OWNERSHIP_ENABLED=true`.
Mặc định vẫn dùng luồng shared-DB cũ; **không bật restricted deployment** trước khi
hoàn tất review và các gate bên dưới.

Cutover phải dừng admission và drain worker phiên bản cũ, migrate, triển khai cả hai
service rồi bật cùng flag; Payment từ chối legacy refund khi flag bật. Không chạy
mixed-version hay giả định zero-downtime. Intent cũ chưa có reservation proof được
giữ để đối soát, không tạo refund hoặc notification mới. Rollback migration bị từ
chối nếu dữ liệu reservation/receipt hoặc intent mới cần bảo toàn; ưu tiên forward
recovery. Payment serialize reservation, refund, compensation và chuyển lease
confirmation bằng advisory transaction lock theo payment, không giữ lock qua HTTP.
Reservation chấp nhận đúng một payment `succeeded` cùng các attempt `failed` lịch sử
nếu outbox của các attempt đó không còn xử lý; `pending`, `refunded`, nhiều payment
thành công hoặc outbox chưa hoàn tất vẫn giữ pending. Điều này không bật retry payment.

Sau khi dừng admission và drain worker, chạy `cd backend && node scripts/c10-cutover-preflight.mjs`
với `DATABASE_URL` của Core được inject an toàn. Lệnh chỉ đọc, in số lượng không chứa
PII và trả mã khác 0 nếu còn refund legacy chưa hoàn tất hoặc notification legacy
chưa gửi/xác định. Xử lý các mục tồn đọng theo quy trình được duyệt, không xóa hoặc
backfill proof giả; chạy lại trên cùng database trước khi bật đồng bộ hai service.
Kết quả là snapshot, không bảo vệ nếu admission/worker cũ tiếp tục chạy. Các số lượng
Payment-owned còn mở là cảnh báo vận hành cần forward recovery, không chứng minh
rollback hoặc cho phép chạy lại binary cũ. Sau khi tạo dữ liệu Payment-owned, không
rollback về binary thiếu guard; tiếp tục dùng phiên bản có guard hoặc forward-fix.

Mục tiêu là thay **mọi** truy cập Payment trực tiếp trong request, replay, finalize,
notification và recovery của C-10; không dựa vào projection tạm thời của C-08.
Các bước runtime dưới đây vẫn cần cross-review và kiểm thử acceptance đầy đủ.

1. **Core chuẩn bị:** Trong transaction chỉ thuộc Core, khóa Booking → Ticket →
   intent, xác minh ownership/OTP và policy 120 phút, rồi tạo intent bền vững có
   UUID ổn định ở trạng thái chuẩn bị chặn check-in. Consume OTP cùng commit intent.
   Không gọi Payment trong transaction. Intent cũ được replay theo cùng booking và
   intent; request đồng thời không tạo intent khác.
2. **Payment reservation:** Core gọi API nội bộ đã xác thực với bookingId và intentId.
   Payment tự xác định và kiểm tra payment/refundability, serial hóa với tất cả
   luồng refund và compensation, rồi commit reservation bền vững gắn một-một với
   bookingId/paymentId/intentId. Response có paymentId, amountVnd và reservation
   version/token do Payment cấp. Replay cùng binding trả cùng kết quả; binding khác
   hoặc trạng thái chưa thể quyết định không được coi là refund thành công. Payment
   phải xử lý cả confirmation outbox đang chạy hoặc response callback bị mất; chỉ
   snapshot trạng thái không đủ để ngăn compensation cạnh tranh.
3. **Refund và hoàn tất:** Core lưu binding/reservation được xác thực, gọi refund
   ngoài transaction với `refund:<paymentId>` và reservation version. Payment tự
   kiểm tra binding, token và số tiền, bảo đảm một kết quả refund bền vững dùng chung
   với compensation. Chỉ một response/replay Payment đã commit, gắn đúng binding,
   chứa refundId, amountVnd và refundedAt hợp lệ mới cho phép Core lưu kết quả và
   finalize Booking/Ticket/Seat trong transaction Core. Notification dùng dữ liệu
   đã xác thực và chỉ gửi sau commit; kết quả mail không thay đổi refund.
4. **Crash và fencing:** Timeout/lost response là unknown, không mở check-in, không
   báo failed/success giả. Worker Core và Payment dùng claim bền vững, fencing và
   replay cùng intent/key với backoff giới hạn; kết quả của worker cũ không được ghi
   đè kết quả mới. Không tự giải phóng reservation chỉ vì hết TTL: Core có thể đã
   commit intent hoặc refund đang chạy. C/D phải chốt giao thức đối soát orphan,
   điều kiện giải phóng có fencing và xử lý terminal failure; cho đến khi xác minh
   an toàn, giữ trạng thái pending và cảnh báo vận hành.
5. **Migration và bảo mật:** Migration tiến cho phép binding trống khi chuẩn bị và
   bỏ FK Payment; intent lịch sử thiếu proof được cách ly, chưa được backfill. Không sửa
   migration đã chạy. Core/Payment dùng runtime role riêng; không thêm grants. Chốt
   API key, Ed25519 audience/scope/TTL, HMAC/replay và correlation cho từng operation
   theo contract được duyệt; không mặc định transport refund hiện tại đã cung cấp
   mọi bảo đảm này.

#### Contract v1 sau feature gate

Hai operation là internal POST Core → Payment, không public; DTO strict, UUID
canonical lowercase và `Cache-Control: no-store`. Tất cả amount là số nguyên VND
an toàn; timestamp là ISO 8601 có timezone. Không dùng snapshot client làm nguồn
thẩm quyền Payment.

| Operation | Scope | Request | Response được chấp nhận |
|---|---|---|---|
| `/internal/v1/payments/cancellation-reservations` | `payment:cancellation-reserve` | `{ bookingId, intentId }` | `200 { status: "reserved", bookingId, intentId, paymentId, amountVnd, reservationVersion }`; `202 { status: "pending", bookingId, intentId }` |
| `/internal/v1/payments/cancellation-refunds` | `payment:refund` | `{ bookingId, intentId, paymentId, amountVnd, reservationVersion }` và `Idempotency-Key: refund:<paymentId>` | `200 { status: "refunded", bookingId, intentId, paymentId, amountVnd, reservationVersion, refundId, refundedAt }`; `202 { status: "pending", bookingId, intentId, paymentId, reservationVersion }` |

`reservationVersion` là UUID fencing do Payment cấp và lưu bền vững. Binding khác,
proof thiếu/sai, unknown 4xx/5xx, timeout và response sai shape không chứng minh
terminal: Core giữ intent chặn check-in để đối soát. Chỉ một mã terminal được định
nghĩa rõ trong implementation, do Payment xác nhận đã ngăn mọi refund cũ/in-flight,
mới cho phép chuyển `failed`. V1 không yêu cầu operation release tự động: reservation
không hết hạn chỉ theo TTL; trường hợp chưa chứng minh an toàn giữ pending và báo
vận hành. Không suy diễn compensation refund cho booking không confirm là cancellation
thành công.

Mỗi operation dùng API key **và** Ed25519 service JWT Core → Payment với đúng scope,
audience, TTL ≤ 60 giây; HMAC raw-body theo D09, timestamp lệch tối đa 300 giây,
event logic ổn định theo operation/intent và correlation được xác thực. Retry giữ
event, body và business key, nhưng dùng JWT/timestamp/correlation mới. Receiver
phải phát hiện event/payload conflict; receipt replay không thay business idempotency
và không được làm kẹt một lần reserve `pending` mãi mãi. Không log token, signature,
raw payload hay email.

| Core state | Cho phép | Chuyển trạng thái |
|---|---|---|
| `preparing` | Chặn check-in; reserve/reconcile cùng intent | Sang `refund_pending` chỉ sau binding/version Payment xác thực; sang `failed` chỉ với terminal proof |
| `refund_pending` | Chặn check-in; refund/replay cùng binding/key | Sang `refunded` chỉ sau kết quả committed được kiểm tra; `failed` chỉ với terminal proof |
| `refunded` | Chặn check-in; finalize/retry | Sang `completed` cùng transaction Booking/Ticket/Seat |
| `completed` / `failed` | Replay kết quả đã lưu | Terminal; không tự refund hoặc tạo mail mới |

Payment phải serialize reservation, refund, compensation và chuyển lease outbox liên
quan theo cùng khóa per-payment và thứ tự khóa thống nhất; không giữ lock qua HTTP.
Khi outbox pending/processing, bảo toàn callback/reconciliation cùng event thay vì
vô hiệu lease hoặc chờ vòng tròn. Phương án chuyển trạng thái chi tiết, backfill
legacy không đủ proof, cutover/rollback và mixed-version vẫn cần được review cùng
implementation; không xem contract dự kiến là bảo đảm exactly-once của provider.

Migration tiến đánh dấu intent mới là Payment-owned và bắt buộc binding đầy đủ,
key canonical, version và amount trước `refund_pending`; intent legacy không được
gán proof giả. V1 chưa có terminal proof hoặc chuyển `preparing` sang `failed`:
khi chưa thể chứng minh an toàn, intent tiếp tục pending và chặn check-in.

**Gate không đổi:** negative SQL 42501 và future-table default deny; C06/C08 giữ
assertions; actual C10 qua signed HTTP và các runtime roles tách biệt, Notification DB
riêng, Mailpit, lost response, crash/restart, concurrency với check-in/compensation
và shutdown nhiều tác vụ. Chỉ bỏ nhãn `C10_PAYMENT_ROW_LOCK` BLOCKED sau khi thiết kế
được review và restricted C10 thực sự PASS; không suy luận từ CI shared-DB.

---

## 3. Thiết kế đã thống nhất trước khi triển khai nghiệp vụ (Milestone S-02)

### 3.1. Kiến trúc ba dịch vụ Express (ADR-005)
Hệ thống chính thức chốt phân chia 3 dịch vụ Express độc lập:

1. **`core-service` (Cổng 3000):**
   - **Phụ trách:** Role A, Role B, Role C (Booking), Role D (Ticket & Check-in).
   - **Các module:** Auth (`/auth`), Cinema (`/cinemas`), Movie (`/movies`), Showtime (`/showtimes`), Booking & Seat Hold (`/bookings`), Ticket & Staff Check-in (`/tickets`).
   - **Lý do giữ module `ticket` tại `core-service`:** Bảng `tickets` liên kết trực tiếp bằng Foreign Key với `bookings`, `booking_seats`, `showtimes` và chịu sự kiểm soát phân quyền cụm rạp (RBAC) của nhân viên soát vé. Đặt tại Core Service giúp đảm bảo toàn vẹn giao dịch ACID và tránh phân tán dữ liệu không cần thiết.

2. **`payment-service` (Cổng 3001 - Role C):**
   - **Phụ trách:** Role C.
   - **Nhiệm vụ:** Quản lý bảng `payments`, cổng thanh toán giả lập (Payment Simulator hỗ trợ mô phỏng thành công, thất bại, timeout), xác thực tính lũy nghiệm qua header `Idempotency-Key`, và xử lý hoàn tiền (`refund`).

3. **`notification-service` (Cổng 3002 - Role D):**
   - **Phụ trách:** Role D.
   - **Nhiệm vụ:** Dịch vụ gửi email độc lập qua SMTP / Transporter, bao gồm: gửi mã xác thực email khi đăng ký, gửi email vé điện tử chứa mã QR khi booking thành công, và gửi email thông báo hủy vé / hoàn tiền.

**Giao tiếp liên dịch vụ (Server-to-Server):**
- Sử dụng prefix `/internal/v1/*`.
- Bắt buộc xác thực bảo mật bằng header `X-Internal-Api-Key: <SECRET_KEY>`.

---

### 3.2. Chuẩn hóa API Contract & Token
- **Prefix Public:** `/api/v1/*` (Client gọi thông qua Vite Dev Proxy tới cổng 3000 hoặc 3001).
- **Prefix Internal:** `/internal/v1/*` (Giao tiếp bảo mật giữa 3 dịch vụ).
- **Định dạng lỗi thống nhất:**
  ```json
  {
    "error": {
      "code": "ERROR_CODE_UPPERCASE",
      "message": "Thông điệp mô tả lỗi chi tiết",
      "details": null
    }
  }
  ```
- **Khắc phục lệch route Auth:** Thống nhất endpoint đăng ký/đăng nhập chuẩn là `POST /api/v1/auth/register` và `POST /api/v1/auth/login`. Mã nguồn `backend/src/modules/auth/auth.routes.js` đã đồng bộ với tài liệu.
- **Thông số JWT & Session:**
  - **Access Token TTL:** 15 phút (chứa `userId`, `role`, `authVersion`; claim `cinemaId` là tương thích cũ, không cấp phạm vi rạp). Phân công rạp được lấy từ database ở mỗi protected request.
  - **Refresh Token TTL:** 7 ngày (lưu trong DB với cơ chế Refresh Token Rotation; thu hồi token cũ ngay khi sinh token mới).
- **Logout:** Xác thực bằng cookie `HttpOnly` (`cinema_refresh`), header `X-Session-User` và `Origin` khớp chính xác `FRONTEND_ORIGIN`, không yêu cầu Bearer Access Token; được khai báo public trong contract và OpenAPI.
- **Email verification code:** Chỉ lưu HMAC-SHA256 của mã (`code_hash`) với pepper cấu hình qua `AUTH_VERIFICATION_PEPPER`; mã gốc chỉ gửi cho người dùng. Nếu chưa cấu hình bộ gửi email (`sendVerificationCode`), đăng ký trả `503 NOTIFICATION_UNAVAILABLE` thay vì tạo tài khoản mà không gửi mã. Khi sender đã cấu hình nhưng SMTP lỗi lúc chạy, đăng ký công khai trả `202` cho mọi nhóm tài khoản (#110, quyết định 2026-12-09, theo yêu cầu Role D): không gửi mail giả cho tài khoản privileged hay hết quota, không nới rate limit; đổi lại người dùng thật không thấy lỗi gửi mail nên lỗi được ghi log `verification_delivery_failed`.

---

### 3.3. Database và Quy tắc Migration
- **Giữ nguyên 4 migration khởi tạo Foundation:**
  1. `001_auth_cinema`: `users`, `cinemas`, `rooms`, `seats`.
  2. `002_movie_showtime`: `movies`, `showtimes`, `prices` (Role B đã hoàn thiện schema chi tiết).
  3. `003_booking`: `showtime_seats`, `bookings`, `booking_seats`, `products`, `booking_items`, `payments`.
  4. `004_ticket`: `tickets`, `ticket_checkins`.
- **Nguyên tắc:** Tuyệt đối không xóa hay sửa các migration cũ đã merge trên `main`. Mọi bổ sung mới (bảng `refresh_sessions`, `email_verification_tokens`, `staff_assignments`, các ràng buộc và bảng nghiệp vụ tiếp theo) được tạo qua migration timestamp tiếp theo, chạy sau bốn migration Foundation.

---

### 3.4. Tham số cốt lõi Booking & Payment (Role C)
Đã thống nhất các thông số nghiệp vụ chính thức:

1. **Thời gian giữ ghế (`seat hold TTL`):** **10 phút** (`600 giây`). Sau thời gian này nếu chưa thanh toán, cron job hoặc transaction kiểm tra sẽ tự động chuyển trạng thái ghế về `available` và booking sang `expired`.
2. **Quy tắc ghế đôi (`couple seat`):** Ghế đôi bắt buộc phải được chọn, giữ và thanh toán theo cặp nguyên tử. Không cho phép mua lẻ một ghế trong cặp ghế đôi.
3. **Chính sách hủy vé & hoàn tiền:**
   - Chỉ áp dụng cho Booking đã `confirmed` và chưa thực hiện Check-in.
   - Thời gian yêu cầu hủy: **Trước giờ chiếu phim tối thiểu 120 phút** (`starts_at - now >= 2 giờ`).
   - Xử lý: Hoàn tiền 100% qua `payment-service`, hủy vé, và giải phóng ghế về trạng thái `available`.
4. **Trạng thái Booking:** `pending` $\rightarrow$ `confirmed` / `cancelled` / `expired`.
5. **Trạng thái Payment:** `pending` $\rightarrow$ `succeeded` / `failed` / `refunded`.
6. **Idempotency:** Bắt buộc gửi header `Idempotency-Key` (chuẩn UUID) trong request thanh toán nhằm ngăn chặn khách bị trừ tiền hai lần khi click đúp hoặc lỗi mạng.

---

### 3.5. Luồng Tích Hợp Chi Tiết (Booking $\rightarrow$ Payment $\rightarrow$ Ticket $\rightarrow$ Email)

1. **Bước 1:** Khách hàng tại Frontend gọi `POST /api/v1/bookings` tới `core-service`. Core Service mở DB Transaction kiểm tra ghế trống, khóa ghế nguyên tử trong bảng `showtime_seats` với `hold_expires_at = now() + 10 phút`, tạo bản ghi `bookings` trạng thái `pending`.
2. **Bước 2:** Frontend gọi `POST /api/v1/payments/process` tới `payment-service` kèm `Idempotency-Key` và `bookingId`. Payment Service lưu bản ghi `payments` và mô phỏng giao dịch.
3. **Bước 3:**
   - Nếu thanh toán **thành công (`succeeded`)**: `payment-service` gọi nội bộ `PATCH /internal/v1/bookings/:id/payment-result` sang `core-service`. Core Service đổi Booking sang `confirmed`, chuyển ghế sang `sold`, sinh bản ghi `tickets` và tạo chuỗi mã QR an toàn (chứa `ticketId`, `showtimeId`, HMAC ký bảo mật).
   - Nếu thanh toán **thất bại (`failed`)** hoặc quá hạn: Core Service hủy booking và lập tức mở khóa ghế.
4. **Bước 4:** `core-service` gọi `POST /internal/v1/notifications/send-ticket` sang `notification-service`. Notification Service dựng template HTML có mã QR và gửi email đến địa chỉ của khách hàng (hoặc Guest Email).

---

## 4. Definition of Done chung

Một Issue phát triển chỉ được chuyển sang **Done** khi đáp ứng các điều kiện phù hợp với phạm vi của Issue đó:

- [ ] Chức năng hoặc tài liệu đã hoàn thành đúng Acceptance Criteria.
- [ ] Không còn phần mock/stub chưa được thông báo rõ trong phạm vi cần bàn giao.
- [ ] Code đúng module ownership và không làm hỏng module liên quan.
- [ ] Đã xử lý lỗi đầu vào, lỗi nghiệp vụ và phân quyền cần thiết.
- [ ] Có kiểm thử phù hợp; những kết quả được báo cáo đều có bằng chứng thực tế.
- [ ] Đã chạy lint, test và build liên quan; CI đạt nếu áp dụng.
- [ ] API Contract, OpenAPI, DB hoặc tài liệu liên quan đã cập nhật khi có thay đổi.
- [ ] Pull Request liên kết với Issue và đã được người khác review.
- [ ] Pull Request đã merge vào `main`.
- [ ] Issue có ghi kết quả thực hiện và link PR, tài liệu, test evidence.
- [ ] Các module phụ thuộc đã được thông báo về thay đổi.
- [ ] Người phụ trách có thể giải thích phần code, thiết kế và kết quả kiểm thử của mình.

---

## 5. Danh sách phụ thuộc và rủi ro (Cập nhật sau S-02)

| Mã | Vấn đề | Trạng thái hiện tại | Hướng xử lý | Phụ trách |
|---|---|---|---|---|
| R-01 | Kiến trúc 3 dịch vụ Express | **Đã giải quyết** | Đã chốt kiến trúc Core (3000), Payment (3001), Notification (3002) tại `architecture.md` | Cả nhóm |
| R-02 | Auth routes thực tế lệch Contract | **Đã đồng bộ** | Đã thống nhất prefix `/api/v1/auth/*`; `auth.routes.js` đã dùng `/register` và `/login` | A |
| R-03 | Quan hệ FK giữa các module | Đã kiểm soát | Giữ module Ticket tại Core Service để đảm bảo toàn vẹn dữ liệu FK | C/D |
| R-04 | Cơ chế giữ ghế và chống trùng | **Đã thống nhất** | TTL 10 phút, kiểm tra nguyên tử tại DB, ghế đôi theo cặp | C |
| R-05 | Tích hợp Booking → Payment → Ticket | **Đã thống nhất** | Đã chốt luồng 4 bước và header `X-Internal-Api-Key` | C/D |
| R-06 | Phân quyền RBAC và Cinema scope | **Đang tích hợp (A-07)** | Role B (`showtime`, `report`, Admin UI) đã kiểm tra scope trên server; `#88` (`D-07`) đã merge; `#91` (`A-07` — live RBAC đa rạp từ `staff_assignments` / `cinemaIds`) chờ review lại | A/B/D |
| R-07 | Kiểm thử, Cloud và Bằng chứng | **Đang triển khai & tích hợp** | Đã có staging Render & smoke evidence tại PR `#97` (`D-08`) và logging/security hardening tại PR `#98` (`D-09`), chờ hợp nhất và nghiệm thu E2E (`D-10` `#99`) | A/B/C/D |
| R-08 | Phân công và Estimate | **Đã chốt kế hoạch 28 ngày (S-01 đã đóng)** | `docs/roles.md` đã ghi nhận đủ 4 thành viên và cả 4 Role (`@trnt-pyu`, `@ntnghia1612`, `@thandan1241`, `@ciroz217`) đã xác nhận khung **28 ngày** tại `#43`; PR `#106` đã merge vào `main` ngày 2026-11-30, `#43` đã đóng, Target Date/Estimate trên GitHub Project đã cập nhật (`2026-12-09`) | Cả nhóm |
| R-09 | Sửa chung file gây conflict | Đã kiểm soát | Chia nhánh theo Issue, review kỹ trước khi merge | Cả nhóm |
| R-10 | Hướng dẫn cài đặt và lockfile | Đã rà soát | Thống nhất dùng `npm ci` do lockfile đã có sẵn trong repo | A/D |

### A-16 user JWT secret length

Require at least 32 UTF-8 bytes for user JWT signing and verification at runtime, including Payment. Explicitly configured invalid keys do not fall back to environment values. This is independent of internal Ed25519 service authentication; deployment must provide a separate real secret. Production and integration evidence remains pending.

### A-16 refresh cookie origin policy

Cookie endpoints require an exact Origin; Referer alone is insufficient and returns 403. Production requires an explicitly configured HTTPS frontend origin for cookie endpoints and returns 503 `AUTH_NOT_CONFIGURED` otherwise, even with the local staging override or forwarded headers. Local HTTP is supported in non-production. This is a local implementation decision; browser, production HTTPS, PostgreSQL, real SMTP and CI evidence remain pending. Password-change and account-lock flows do not exist here and must revoke sessions if introduced.

### D13 integrated tooling and local bootstrap (#160)

After #161, use one shared bounded rate-limit store, catalog-only compression and runtime Zod-generated OpenAPI 3.1 with explicit wire adapters for refinements/coercion/headers/security and manually specified response DTOs. Regenerate the checked-in manifest deterministically and reject drift; do not silently change endpoint authorization or owner contracts. The default root Compose override is local/demo only: generated credentials persisted in private volumes, distinct runtime identities and separate one-shot migrator, idempotent catalog seed registry. Existing explicit D11/D12 restricted QA overlays remain supported; no production rollout or cloud topology waiver. B11 confirms coverage denominator/metric and D10 owns final deployment/5-flow acceptance. See D13 traceability and #169 for exact verification and review.
