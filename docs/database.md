# Database – Kiến Trúc Dữ Liệu & Migration (S-02)

> **S08 · #177** Hai migration 20261214000100 và 20261214000200 thêm users.full_name (100), users.phone (16), movies.archived_at (timestamptz), đều cho phép NULL. Không đổi khóa ngoại. Ảnh và trailer được nâng cấp riêng. Rollback schema bỏ các cột mới và mất giá trị đã điền, không tự hoàn tác dữ liệu seed. Xem [vận hành](evidence/S-08/operations.md).

Tài liệu thiết kế toàn diện cơ sở dữ liệu **PostgreSQL 17** cho hệ thống Cinema Ticket Booking System, đáp ứng kiến trúc 3 dịch vụ Express (Core, Payment, Notification) và các quy chuẩn nghiệp vụ đã chốt tại mốc S-02.

---

## 1. Sơ Đồ Thực Thể Liên Kết (ERD Toàn Hệ Thống)

```mermaid
erDiagram
    USERS ||--o{ REFRESH_SESSIONS : "has"
    USERS ||--o{ EMAIL_VERIFICATION_TOKENS : "has"
    USERS ||--o{ STAFF_ASSIGNMENTS : "receives"
    CINEMAS ||--o{ STAFF_ASSIGNMENTS : "contains"
    CINEMAS ||--o{ ROOMS : "contains"
    ROOMS ||--o{ SEATS : "contains"
    SEATS ||--o| SEATS : "pairs_couple"

    MOVIES ||--o{ SHOWTIMES : "scheduled_in"
    ROOMS ||--o{ SHOWTIMES : "hosts"
    SHOWTIMES ||--o{ PRICES : "defines"
    SHOWTIMES ||--o{ SHOWTIME_SEATS : "allocates"
    SEATS ||--o{ SHOWTIME_SEATS : "maps_to"

    USERS ||--o{ BOOKINGS : "places"
    SHOWTIMES ||--o{ BOOKINGS : "booked_for"
    BOOKINGS ||--o{ SHOWTIME_SEATS : "holds"
    BOOKINGS ||--o{ BOOKING_SEATS : "contains"
    SHOWTIME_SEATS ||--o{ BOOKING_SEATS : "confirms"
    PRODUCTS ||--o{ BOOKING_ITEMS : "ordered_in"
    BOOKINGS ||--o{ BOOKING_ITEMS : "includes"

    BOOKINGS ||--o{ PAYMENTS : "settled_by"
    BOOKINGS ||--o| BOOKING_CANCELLATION_INTENTS : "cancels_with"
    BOOKINGS ||--o{ TICKET_LOOKUP_CHALLENGES : "verified_by"
    BOOKINGS ||--o{ TICKETS : "issues"
    BOOKING_SEATS ||--|| TICKETS : "generates"
    TICKETS ||--o{ TICKET_CHECKINS : "validated_by"
    USERS ||--o{ TICKET_CHECKINS : "scanned_by"

    USERS {
        string full_name
        string phone
        uuid id PK
        string email UK
        string password_hash
        string role "customer | staff | manager | admin"
        boolean email_verified
        integer authorization_version "default 0"
        timestamp created_at
        timestamp updated_at
    }

    REFRESH_SESSIONS {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        timestamp expires_at
        timestamp revoked_at
        uuid replaced_by_session_id FK
        timestamp created_at
        timestamp updated_at
    }

    EMAIL_VERIFICATION_TOKENS {
        uuid id PK
        uuid user_id FK
        string code_hash
        timestamp expires_at
        boolean used
        timestamp created_at
    }

    STAFF_ASSIGNMENTS {
        uuid id PK
        uuid user_id FK
        uuid cinema_id FK
        string role "staff | manager"
        timestamp created_at
        timestamp updated_at
    }

    CINEMAS {
        uuid id PK
        string name
        string address
    }

    ROOMS {
        uuid id PK
        uuid cinema_id FK
        string name
    }

    SEATS {
        uuid id PK
        uuid room_id FK
        string row_label
        int seat_number
        string seat_type "standard | vip | couple"
        uuid couple_pair_id FK "nullable"
    }

    MOVIES {
        timestamptz archived_at
        uuid id PK
        string title
        int duration_minutes
        string poster_url
        text description
        string genre
        string director
        text cast
        date release_date
        string rating "P | K | T13 | T16 | T18 | C"
        string format "2D | 3D | IMAX"
        string language
        string trailer_url
        string status "now_showing | coming_soon | ended"
        timestamp created_at
        timestamp updated_at
    }

    SHOWTIMES {
        uuid id PK
        uuid movie_id FK
        uuid room_id FK
        timestamp starts_at
        timestamp ends_at
        int cleaning_buffer_minutes "default 15"
        string status "draft | on_sale | started | completed"
        timestamp created_at
        timestamp updated_at
    }

    PRICES {
        uuid id PK
        uuid showtime_id FK
        string seat_type "standard | vip | couple"
        int amount_vnd
        timestamp created_at
        timestamp updated_at
    }

    SHOWTIME_SEATS {
        uuid id PK
        uuid showtime_id FK
        uuid seat_id FK
        string status "available | held | sold"
        timestamp hold_expires_at
        uuid held_by_booking_id FK
    }

    BOOKINGS {
        uuid id PK
        uuid user_id FK "nullable for guest"
        uuid showtime_id FK
        string reference_code UK
        string guest_email
        string guest_full_name
        string guest_phone
        string status "pending | confirmed | cancelled | expired"
        int total_amount_vnd
        timestamp created_at
        timestamp updated_at
    }

    BOOKING_SEATS {
        uuid id PK
        uuid booking_id FK
        uuid showtime_seat_id FK
        int unit_price_vnd
    }

    PRODUCTS {
        uuid id PK
        string name
        int price_vnd
        string image_url
        text description "nullable"
        boolean is_active "default true"
        timestamp created_at
        timestamp updated_at
    }

    BOOKING_ITEMS {
        uuid id PK
        uuid booking_id FK
        uuid product_id FK
        int quantity
        int unit_price_vnd
    }

    PAYMENTS {
        uuid id PK
        uuid booking_id FK
        string idempotency_key UK
        int amount_vnd
        string status "pending | succeeded | failed | refunded"
        string provider_reference UK
        timestamp paid_at
        timestamp refunded_at
        timestamp created_at
        timestamp updated_at
    }

    TICKETS {
        uuid id PK
        uuid booking_id FK
        uuid booking_seat_id FK,UK
        string qr_token_hash UK
        string manual_code_hash UK "nullable"
        string status "valid | used | cancelled"
        timestamp issued_at
        timestamp checked_in_at
    }

    TICKET_CHECKINS {
        uuid id PK
        uuid ticket_id FK
        uuid staff_user_id FK
        string result
        timestamp created_at
    }

    TICKET_LOOKUP_CHALLENGES {
        uuid id PK
        uuid booking_id FK
        string delivery_email
        string otp_hash
        timestamp expires_at
        timestamp used_at
        int attempts
        timestamp created_at
    }

    TICKET_LOOKUP_RATE_LIMITS {
        string key_hash PK
        timestamp window_started_at
        int attempt_count
    }

    BOOKING_CANCELLATION_INTENTS {
        uuid id PK
        uuid booking_id FK,UK
        uuid payment_id "tham chiếu logic tới payments.id"
        string refund_idempotency_key UK
        string status "refund_pending | refunded | failed | completed"
        string refund_id
        timestamp refunded_at
        timestamp created_at
        timestamp completed_at
    }
```

ERD không vẽ quan hệ FK từ cancellation intent sang Payment: `payment_id` là tham chiếu logic; migration [C10](../backend/db/migrations/20261210000500_c10_payment_logical_reference.cjs) bỏ FK trong `up`. FK lịch sử `payments.booking_id` vẫn được khai báo trong [migration booking](../backend/db/migrations/20261111000300_booking.cjs).

### Bảng bổ sung theo migration và SQL

| Bảng / owner | Cột, khóa và index | Nguồn |
|---|---|---|
| `catalog_installations` / Core, marker bảo trì dataset | `version varchar(64)` PK; không khai báo FK hoặc index riêng. | [migration](../backend/db/migrations/20261215000100_s08_catalog_installation.cjs) |
| `password_reset_tokens` / Core Auth | `id uuid` PK; `user_id uuid` NOT NULL FK users(id) ON DELETE CASCADE; `token_hash varchar(255)` NOT NULL UNIQUE; `expires_at timestamptz` NOT NULL; `used boolean` NOT NULL default false; `created_at timestamptz` NOT NULL default now; index (`user_id`, `used`, `created_at`). | [migration](../backend/db/migrations/20261206000100_a09_password_reset_tokens.cjs) |
| `notification_receipts` / Notification DB | `source varchar(64)` NOT NULL CHECK core-service; `event_id varchar(128)` NOT NULL; `fingerprint char(64)` NOT NULL CHECK hex; `status varchar(16)` NOT NULL CHECK processing/sent/unknown; `updated_at timestamptz` NOT NULL default now; PK (`source`, `event_id`); không khai báo FK hoặc index riêng. | [SQL](../deploy/notification/init.sql) |

---

## 2. Phân Vùng Sở Hữu Bảng Dữ Liệu (Database Ownership)

Hệ thống sử dụng chung một cụm cơ sở dữ liệu PostgreSQL 17 nhưng phân định ranh giới sở hữu (Domain Boundaries) rõ ràng giữa các dịch vụ:

### 2.1. Phân Vùng Thuộc `core-service` (Port 3000)

- **Role A (Auth & Cinema):** `users`, `refresh_sessions`, `email_verification_tokens`, `password_reset_tokens`, `staff_assignments`, `cinemas`, `rooms`, `seats`.
- **Role B (Movie & Showtime):** `movies`, `showtimes`, `prices`; `catalog_installations` là marker bảo trì dataset.
- **Role C (Booking & Catalog):** `showtime_seats`, `bookings`, `booking_seats`, `products`, `booking_items`, `booking_cancellation_intents`.
- **Role D (Ticket & Check-in):** `tickets`, `ticket_checkins`, `ticket_lookup_challenges`, `ticket_lookup_rate_limits`.
- _Quyền hạn:_ Đọc/Ghi trực tiếp các bảng trên qua connection pool của Knex.

### 2.2. Phân Vùng Thuộc `payment-service` (Port 3001)

- **Role C (Payment Domain):** Bảng `payments`.
- _Quyền hạn độc quyền:_ Chỉ có `payment-service` mới được phép ghi vào bảng `payments`.
- `core-service` không can thiệp trực tiếp vào bảng `payments` mà nhận kết quả thanh toán thông qua API nội bộ `/internal/v1/bookings/:id/payment-result`.

### 2.2.1. C-06 internal service boundary

- `payment-service` chỉ đọc/ghi `payments`, `payment_confirmation_outbox`, `payment_refunds`, `payment_cancellation_reservations` và `payment_internal_event_receipts`.
- Trước khi tạo Payment hoặc trả lịch sử Payment, Payment gọi
  `POST /internal/v1/bookings/:id/payment-access`. Core xác thực API key/HMAC,
  ownership, tổng tiền, trạng thái Booking và hold còn hiệu lực rồi trả DTO
  allowlist.
- Core giữ quyền đọc/lock độc quyền `bookings`, `booking_seats`,
  `showtime_seats` và `internal_event_receipts`. Core callback
  `/internal/v1/bookings/:id/payment-result` tin payload Payment đã được HMAC
  xác thực; callback chỉ đối chiếu amount với Booking và không đọc bảng
  `payments`.
- Final confirmation vẫn recheck hold, chuyển `held -> sold` và phát hành
  Ticket trong một transaction của Core. Payment không được sửa hoặc khóa trực
  tiếp các bảng Booking/Seat.

### 2.3. Notification

`notification_receipts` thuộc database Notification theo [SQL khởi tạo](../deploy/notification/init.sql); `internal_event_receipts` thuộc Core theo [migration](../backend/db/migrations/20261128000100_d09_internal_event_receipts.cjs) và boundary ở trên. Cấu hình và quyền runtime chưa được kiểm trong lượt này.

### Chỉ mục được đặt tên

| Tên | Bảng / cột hoặc biểu thức | Migration |
|---|---|---|
| `movies_status_created_at_idx` | movies(status, created_at) | B11 |
| `showtimes_movie_status_starts_at_idx` | showtimes(movie_id, status, starts_at) | B11 |
| `showtimes_status_starts_at_idx` | showtimes(status, starts_at) | B11 |
| `bookings_showtime_status_idx` | bookings(showtime_id, status) | B11 |
| `tickets_booking_id_idx` | tickets(booking_id) | B11 |
| `bookings_user_created_at_idx` | bookings(user_id, created_at) | C08 |
| `bookings_status_created_at_idx` | bookings(status, created_at) | C08 |
| `bookings_reference_code_lower_idx` | bookings(LOWER(reference_code)) | C08 |
| `internal_event_receipts_received_at_idx` | internal_event_receipts(received_at) | D09 |
| `ticket_lookup_challenges_cancellation_intent_id_index` | ticket_lookup_challenges(cancellation_intent_id) | C10 |

Nguồn: [B11](../backend/db/migrations/20261212000100_b11_perf_indexes.cjs), [C08](../backend/db/migrations/20261206000100_c08_booking_history_indexes.cjs), [D09](../backend/db/migrations/20261205000100_d09_receipt_received_at_index.cjs), [C10](../backend/db/migrations/20261210000200_c10_guest_challenge_recovery.cjs). Tên migration không chứng minh index đã áp dụng trên runtime.

Rà transaction: [cancellation service](../backend/src/modules/booking/booking.cancellation.service.js) khóa và kiểm lại dữ liệu trong transaction; boundary callback ở §2.2.1. Bằng chứng runtime khác SHA không chứng nhận HEAD: [D10](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) `8d57521` 16 PASS, 5 flows theo bàn giao; không suy ra đã kiểm mọi interleaving. Quyết định lịch sử và cập nhật ở [ADR](decisions.md); quyền DB và rollback runtime chưa xác minh.

---

## 3. Lịch Sử & Đặc Tả Migration Nền Tảng (Foundation)

Các migration này đã được nạp trên môi trường Foundation, **tuyệt đối không chỉnh sửa trực tiếp** để đảm bảo tương thích ngược:

1. **`20261111000100_auth_cinema.cjs` (Role A):**
   - Khởi tạo bảng `users` (`id`, `email`, `password_hash`, `role`, `email_verified`, timestamps).
   - Khởi tạo bảng `cinemas` (`id`, `name`, `address`).
   - Khởi tạo bảng `rooms` (`id`, `cinema_id`, `name`, `UNIQUE(cinema_id, name)`).
   - Khởi tạo bảng `seats` (`id`, `room_id`, `row_label`, `seat_number`, `seat_type`, `UNIQUE(room_id, row_label, seat_number)`).

2. **`20261117000100_auth_sessions_verification_assignments.cjs` (Role A):**
   - Khởi tạo `email_verification_tokens` liên kết với `users`, có mã xác thực được băm bằng HMAC-SHA256 (`code_hash`), thời hạn và cờ `used`; mã gốc chỉ gửi cho người dùng, không lưu trong database.
   - Khởi tạo `refresh_sessions` với `token_hash` duy nhất, thời hạn, thu hồi và liên kết phiên được thay thế.
   - Khởi tạo `staff_assignments` liên kết người dùng với cụm rạp, vai trò `staff` hoặc `manager`, và khóa duy nhất theo cặp người dùng/rạp.

3. **`20261111000200_movie_showtime.cjs` (Role B):**
   - Khởi tạo bảng `movies` (đã tích hợp đầy đủ các trường: `title`, `duration_minutes`, `poster_url`, `description`, `genre`, `director`, `cast`, `release_date`, `rating`, `format`, `language`, `trailer_url`, `status`, timestamps).
   - Khởi tạo bảng `showtimes` (`id`, `movie_id`, `room_id`, `starts_at`, `ends_at`, `cleaning_buffer_minutes`, `status`, timestamps, `INDEX(room_id, starts_at)`).
   - Khởi tạo bảng `prices` (`id`, `showtime_id`, `seat_type`, `amount_vnd`, `UNIQUE(showtime_id, seat_type)`).

4. **`20261111000300_booking.cjs` (Role C):**
   - Khởi tạo bảng `showtime_seats` (`id`, `showtime_id`, `seat_id`, `status`, `hold_expires_at`, `UNIQUE(showtime_id, seat_id)`).
   - Khởi tạo bảng `bookings` (`id`, `user_id`, `showtime_id`, `reference_code`, `guest_email`, `status`, `total_amount_vnd`, timestamps).
   - Khởi tạo bảng `booking_seats` (`id`, `booking_id`, `showtime_seat_id`, `unit_price_vnd`, `UNIQUE(booking_id, showtime_seat_id)`).
   - Khởi tạo bảng `payments` (`id`, `booking_id`, `amount_vnd`, `status`, `provider_reference`, timestamps).
   - Khởi tạo bảng `products` (`id`, `name`, `price_vnd`) và `booking_items` (`id`, `booking_id`, `product_id`, `quantity`, `unit_price_vnd`). C-05 bổ sung `CHECK (price_vnd >= 0)` cho Product; `price_vnd` không được null và âm bị database từ chối.
   - Migration C-05 kiểm tra dữ liệu hiện hữu trước khi thêm constraint. Nếu đã có `price_vnd < 0`, migration dừng với thông báo yêu cầu remediation thủ công; không tự sửa hoặc xóa dữ liệu nghiệp vụ.

5. **`20261111000400_ticket.cjs` (Role D):**
   - Khởi tạo bảng `tickets` (`id`, `booking_id`, `booking_seat_id`, `qr_token_hash`, `status`, `issued_at`, `checked_in_at`).
   - Áp dụng `UNIQUE(booking_seat_id)` và `UNIQUE(qr_token_hash)`.
   - Khởi tạo bảng `ticket_checkins` (`id`, `ticket_id`, `staff_user_id`, `result`, `created_at`).

6. **`20261120000100_ticket_lookup_challenges.cjs` (Role D):**
   - Khởi tạo `ticket_lookup_challenges` (`id`, `booking_id`, `delivery_email`, `otp_hash`, `expires_at`, `used_at`, `attempts`, `created_at`) và `ticket_lookup_rate_limits` (`key_hash`, `window_started_at`, `attempt_count`) phục vụ tra cứu vé OTP của D-06.

7. **`20261123000100_seat_couple_pairs.cjs` (Role A):**
   - Bổ sung cột `seats.couple_pair_id` (`nullable`, FK tự tham chiếu `seats.id`).

8. **`20261124000100_c01_booking_constraints.cjs` (Role C):**
   - Phụ thuộc migration `20261123000100_seat_couple_pairs.cjs` của Role A-05 để tạo `seats.couple_pair_id`. C-01 không tạo/xóa cột này và thêm CHECK `couple_pair_id IS NULL OR couple_pair_id <> id` để chặn ghế tự ghép.
   - Bổ sung `showtime_seats.held_by_booking_id` (FK), index cho booking đang giữ và index tra cứu ghế theo suất/trạng thái/hạn giữ.
   - Bổ sung `bookings.guest_full_name`, `bookings.guest_phone`, `payments.idempotency_key`, `payments.paid_at`, `payments.refunded_at`, và `products.image_url`.
   - Chuẩn hóa trạng thái ghế `booked` cũ thành `sold`, sau đó áp dụng `CHECK` cho trạng thái ghế, booking và payment.

9. **`20261125000100_c02_cancellation_intents.cjs` (Role C):**
   - Tạo bảng `booking_cancellation_intents` để lưu intent hủy/refund bền vững.
   - Khóa một intent duy nhất theo `booking_id`, gắn với đúng `payment_id` và dùng `refund:<paymentId>` làm refund idempotency key; retry cùng cặp trả cùng shape, payment mismatch bị từ chối.
   - Trạng thái: `refund_pending -> refunded -> completed`; nếu Payment đã `refunded`, reconciliation đồng bộ timestamp từ `payments.refunded_at` và không tạo refund mới.
   - `failed` chỉ khi Payment Service xác nhận dứt khoát không có refund; đây là terminal, không tự động retry sau khi mở lại check-in. Payment Service xác nhận refund trước; Core ghi `completed` cùng transaction cập nhật Booking, Ticket và Seat.
**`20261206000100_c10_cancellation_notifications.cjs` và `20261206000200_c10_cancellation_challenge_replay.cjs`:**
    - Bổ sung durable notification outbox/idempotency cho intent và bind đúng Guest OTP đã tiêu thụ với intent hủy.
    - `notification_status` cho phép `pending/sent` trước khi migration claim tiếp theo mở thêm `processing/unknown`.
    - Ban đầu mỗi intent có tối đa một challenge hủy; migration `20261210000200` sau đó cho phép nhiều challenge. Challenge đã dùng chỉ được replay cho chính intent đã bind.
**`20261207000100_c10_notification_claim.cjs` và `20261207000200_c10_recovery_schedule.cjs`:**
    - Lưu trạng thái claim `processing/unknown`, attempt và thời điểm reconciliation cho refund/notification.
    - Không tự động đổi `unknown` thành thành công; caller retry bằng cùng event/idempotency key và đối soát receiver.
   - D-07 phải kiểm tra intent sau khi khóa Booking/Ticket. `preparing`, `refund_pending` và `refunded` chặn check-in; `failed` và `completed` không chặn.

**`20261210000100`–`20261210000600` (C-10):**
   - Lưu payload, transport và claim token cho notification recovery; challenge Guest được phép bind nhiều lần vào cùng intent.
   - Thêm trạng thái `preparing`, reservation Payment có version/fence và số tiền authoritative; tạo `payment_internal_event_receipts` chống replay.
   - Bỏ FK cross-owner từ intent sang Payment và thêm binding/ownership bất biến cho intent Payment-owned. Các rollback guard từ chối khi dữ liệu chưa được xử lý.

10. **`20261129000100_d07_manual_credential.cjs` (Role D):**
   - Bổ sung `tickets.manual_code_hash` với kiểu `VARCHAR(64)`, cho phép `NULL` và có ràng buộc `UNIQUE`.
   - Chỉ lưu SHA-256 hash của mã nhập thủ công; không lưu credential gốc.
   - Vé legacy chưa có manual credential giữ nguyên QR hiện tại và có thể nhận mã mới sau khi tra cứu vé bằng OTP thành công.
   - D-05 phát hành QR và manual credential cho vé mới. D-06 xoay đồng thời hai credential của vé còn hợp lệ trong transaction.
   - D-07 không sử dụng Ticket UUID làm credential soát vé. Credential cũ đã bị thay thế không còn được chấp nhận.
   - Migration rollback chỉ xóa cột `manual_code_hash`.

11. **`20261129000200_a07_authorization_version.cjs` (Role A):**
   - Bổ sung `users.authorization_version` (`integer`, `NOT NULL`, mặc định 0). Giá trị tăng mỗi khi role thay đổi để vô hiệu hóa access token đã cấp; xem `docs/a07-auth-version-migration.md`.

12. **`20261206000200_b10_product_catalog_fields.cjs` (Role B / B-10, `#119`):**
   - Bổ sung các cột cấu hình danh mục cho bảng `products`: `description` (`TEXT`, nullable), `is_active` (`BOOLEAN`, `NOT NULL`, mặc định `true`), `created_at` và `updated_at` (`TIMESTAMPTZ`, mặc định `NOW()`).
   - Phối hợp quyền sở hữu với Role C: Admin quản trị danh mục combo qua `/api/v1/admin/products`; `GET /api/v1/products` và bước Checkout (`BookingRepository.calculateLockedTotals`) chỉ đọc combo `is_active = true`; cập nhật giá combo không làm thay đổi price snapshot đã lưu trong `booking_items.unit_price_vnd`; xóa combo đã phát sinh đơn bị chặn bằng `409 RESOURCE_IN_USE`.

---

## 4. Thiết Kế Migration Mở Rộng (lịch sử)

Khối thiết kế bên dưới là ghi chú lịch sử cho các ràng buộc nghiệp vụ sẽ được triển khai ở các issue sau. Migration A01 đã triển khai phần Auth/Cinema cần thiết trong
`backend/db/migrations/20261117000100_auth_sessions_verification_assignments.cjs`;
không chạy nguyên khối ví dụ này trên database.

```javascript
// backend/db/migrations/20261115000500_constraints_and_auth_sessions.cjs
exports.up = async function (knex) {
  // 1. Quản lý phiên Refresh Token Rotation & Email Verification (Role A)
  await knex.schema.createTable("refresh_tokens", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.uuid("user_id")
      .notNullable()
      .references("id")
      .inTable("users")
      .onDelete("CASCADE");
    t.string("token_hash", 255).notNullable().unique();
    t.timestamp("expires_at", { useTz: true }).notNullable();
    t.timestamp("revoked_at", { useTz: true }).nullable();
    t.uuid("replaced_by_token_id").nullable();
    t.timestamps(true, true);
    t.index(["user_id", "token_hash"]);
  });

  await knex.schema.createTable("email_verifications", (t) => {
    t.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    t.string("email", 255).notNullable();
    t.string("code", 20).notNullable();
    t.timestamp("expires_at", { useTz: true }).notNullable();
    t.timestamp("consumed_at", { useTz: true }).nullable();
    t.timestamps(true, true);
    t.index(["email", "code"]);
  });

  // 2. Bổ sung liên kết phân công cụm rạp cho nhân viên trên bảng users
  await knex.schema.alterTable("users", (t) => {
    t.uuid("cinema_id")
      .nullable()
      .references("id")
      .inTable("cinemas")
      .onDelete("SET NULL");
  });

  // 3. Bổ sung liên kết cặp ghế đôi nguyên tử trên bảng seats
  await knex.schema.alterTable("seats", (t) => {
    t.uuid("couple_pair_id")
      .nullable()
      .references("id")
      .inTable("seats")
      .onDelete("SET NULL");
  });

  // 4. Mở rộng ràng buộc khóa giữ chỗ trên showtime_seats (Role C)
  await knex.schema.alterTable("showtime_seats", (t) => {
    t.uuid("held_by_booking_id")
      .nullable()
      .references("id")
      .inTable("bookings")
      .onDelete("SET NULL");
    t.index(["showtime_id", "status", "hold_expires_at"]);
  });

  // 5. Bổ sung số điện thoại khách trên bookings
  await knex.schema.alterTable("bookings", (t) => {
    t.string("guest_phone", 20).nullable();
  });

  // 6. Ràng buộc bảo đảm tính lũy nghiệm và hoàn tiền trên payments (Role C)
  await knex.schema.alterTable("payments", (t) => {
    t.string("idempotency_key", 100).nullable().unique();
    t.timestamp("paid_at", { useTz: true }).nullable();
    t.timestamp("refunded_at", { useTz: true }).nullable();
  });

  // 7. Ràng buộc chống phát hành 2 vé cho cùng 1 ghế và index tra cứu QR (Role D)
  await knex.schema.alterTable("tickets", (t) => {
    t.unique(["booking_seat_id"]); // Mỗi chỗ ngồi chỉ có duy nhất 1 vé hợp lệ
    t.index(["reference_code"]);
    t.index(["qr_code"]);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable("tickets", (t) => {
    t.dropUnique(["booking_seat_id"]);
    t.dropIndex(["reference_code"]);
    t.dropIndex(["qr_code"]);
  });
  await knex.schema.alterTable("payments", (t) => {
    t.dropColumn("refunded_at");
    t.dropColumn("paid_at");
    t.dropUnique(["idempotency_key"]);
    t.dropColumn("idempotency_key");
  });
  await knex.schema.alterTable("bookings", (t) => {
    t.dropColumn("guest_phone");
  });
  await knex.schema.alterTable("showtime_seats", (t) => {
    t.dropColumn("held_by_booking_id");
  });
  await knex.schema.alterTable("seats", (t) => {
    t.dropColumn("couple_pair_id");
  });
  await knex.schema.alterTable("users", (t) => {
    t.dropColumn("cinema_id");
  });
  await knex.schema.dropTableIfExists("email_verifications");
  await knex.schema.dropTableIfExists("refresh_tokens");
};
```

---

## 5. Các Cơ Chế Ràng Buộc Nghiệp Vụ Cốt Lõi

### 5.1. Cơ Chế Khóa Ghế Nguyên Tử Chống Trùng (Atomic Seat Hold)

- **TTL giữ ghế:** Đúng **10 phút** (`600s`).
- **Xử lý đồng thời (Concurrency Control):**
  Khi khách hàng gửi yêu cầu đặt chỗ `POST /api/v1/bookings`, backend mở một PostgreSQL Transaction và khóa các hàng liên quan bằng câu lệnh:
  ```sql
  SELECT id, status, hold_expires_at
  FROM showtime_seats
  WHERE showtime_id = :showtimeId AND seat_id IN (:seatIds)
  ORDER BY id
  FOR UPDATE;
  ```
- Với request giữ mới, transaction khóa dòng `showtimes` trước, xác nhận `on_sale` và `starts_at > clock_timestamp()`, sau đó khóa Booking hết hạn và các `showtime_seats`. Idempotent replay khóa Booking theo `hold_idempotency_key` và kiểm tra fingerprint trước khi tra cứu hoặc khóa `showtimes`, nên retry cùng key nhưng payload khác trả `409 IDEMPOTENCY_CONFLICT`. Cleanup, tạo hold, replay và release sắp xếp các hàng `showtime_seats` theo ID; cleanup cũng sắp xếp Booking theo ID. Hai request giữ cùng suất/ghế được tuần tự hóa; transaction thắng giữ ghế, transaction sau quan sát trạng thái `held` và trả `409 SEAT_ALREADY_HELD`.
- Transaction khóa các hàng `prices` và `products` liên quan theo ID trước khi chụp giá và ghi Booking. Việc cập nhật giá hàng đó phải chờ transaction; nếu cập nhật hoàn tất trước, hold dùng giá mới. Tổng tiền phải là số nguyên không âm trong giới hạn PostgreSQL `integer`; combo không được lặp product ID. Database bảo toàn `products.price_vnd >= 0`, còn application kiểm tra tổng và giá Seat trước khi ghi. Bất kỳ lỗi nào cũng rollback Booking, `booking_seats`, `booking_items` và trạng thái ghế.
- `Idempotency-Key` được lưu duy nhất cùng SHA-256 fingerprint của payload/owner. Retry cùng key và payload trả lại booking; key tái sử dụng cho payload khác trả `409 IDEMPOTENCY_CONFLICT`.
- Customer Bearer chỉ được dùng sau khi JWT được xác minh và `users` hiện tại vẫn tồn tại, `email_verified = true`, `role = customer` và `authorization_version` khớp token. Không dùng role claim cũ làm quyền truy cập; lỗi lookup authorization trả `503`.
- **Điều kiện hợp lệ để giữ ghế:**
  Mỗi ghế phải thỏa mãn:
  `status = 'available'` sau bước cleanup hold hết hạn. Nếu bất kỳ ghế nào vẫn `held` hoặc đã `sold`, transaction rollback và trả `409 SEAT_ALREADY_HELD`; client có thể thử lại nếu hold vừa hết hạn trong lúc transaction đang chờ khóa. Tại đúng thời điểm hết hạn, hold không còn hiệu lực.

### 5.1.1. Giải phóng hold hết hạn và hủy chủ động

- C-04 bổ sung `bookings.hold_idempotency_key` (UNIQUE) và `bookings.hold_request_fingerprint`.
- GET SeatMap chỉ tính trạng thái hiển thị và không ghi database. Khi tạo hold mới cho suất chiếu, transaction tìm hold có `hold_expires_at <= clock_timestamp()`, khóa Booking trước rồi khóa ghế theo ID, chuyển các ghế hết hạn về `available` và Booking `pending` không còn hold sang `expired`. Cleanup chỉ commit khi transaction tạo hold thành công; không có worker dọn nền.
- Booking `pending` có hold hết TTL không phải là hold hợp lệ. Release/replay phải kiểm tra hạn thực tế; C-05/C-06/C-07 không được suy ra hold còn hạn chỉ từ trạng thái `pending`.
- `DELETE /api/v1/bookings/{id}/hold` khóa Booking và mọi seat do booking giữ. Customer phải khớp `user_id`; Guest phải ký đúng `guestCheckoutToken` HMAC theo booking. Chỉ chủ sở hữu được chuyển Booking sang `cancelled` và giải phóng toàn bộ seat.
- Cleanup và release không xóa lịch sử `booking_seats`; các dòng này vẫn phục vụ kiểm toán nhưng seat khả dụng không còn tham chiếu tới hold.

```mermaid
sequenceDiagram
    actor A as Client A
    actor B as Client B
    participant APIA as Booking API A
    participant APIB as Booking API B
    participant DB as PostgreSQL
    A->>APIA: POST booking + Idempotency-Key A
    B->>APIB: POST cùng ghế + Idempotency-Key B
    APIA->>DB: BEGIN; khóa showtime
    APIB->>DB: BEGIN; chờ khóa showtime
    APIA->>DB: Cleanup hết hạn; khóa và kiểm tra ghế
    APIA->>DB: Ghi booking và hold TTL 10 phút; COMMIT
    APIA-->>A: 201 pending
    DB-->>APIB: Nhận khóa; đọc ghế đã held
    APIB->>DB: ROLLBACK
    APIB-->>B: 409 SEAT_ALREADY_HELD
```

### 5.1.2. Xử lý thiếu `showtime_seats`

SeatMap trả HTTP 500 và ghi sự kiện `seat_map_unexpected_error`, không tự tạo ghế. Nhân viên vận hành lấy UUID suất chiếu từ báo cáo sự cố, kiểm tra log/giám sát và sao lưu trước khi sửa; không ghi thông tin khách hoặc token vào log. Trong `psql`, đặt biến `showtime_id` là UUID đã xác minh rồi dùng truy vấn chỉ đọc:

```sql
\set showtime_id '00000000-0000-4000-8000-000000000000'
SELECT s.id, s.row_label, s.seat_number
FROM showtimes sh
JOIN seats s ON s.room_id = sh.room_id
LEFT JOIN showtime_seats ss ON ss.showtime_id = sh.id AND ss.seat_id = s.id
WHERE sh.id = :'showtime_id'::uuid AND ss.id IS NULL;
```

Chỉ với suất `draft` chắc chắn chưa từng có booking hoặc hold, sau khi ngừng các tác vụ ghi liên quan và đối chiếu lịch sử/backup, có thể khởi tạo các dòng thiếu trong transaction sau. Thay UUID mẫu trước khi chạy; xác nhận số dòng và dữ liệu trước `COMMIT`, nếu không khớp dùng `ROLLBACK`.

```sql
BEGIN;
SELECT id, status FROM showtimes WHERE id = :'showtime_id'::uuid FOR UPDATE;
INSERT INTO showtime_seats (showtime_id, seat_id, status)
SELECT sh.id, s.id, 'available'
FROM showtimes sh
JOIN seats s ON s.room_id = sh.room_id
WHERE sh.id = :'showtime_id'::uuid
  AND sh.status = 'draft'
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = sh.id)
ON CONFLICT (showtime_id, seat_id) DO NOTHING;
-- Kiểm tra dữ liệu, sau đó COMMIT hoặc ROLLBACK.
```

Với suất đã mở bán hoặc có lịch sử booking/hold, không tự đánh dấu `available`: cô lập suất và phối hợp owner khôi phục từ backup/audit đáng tin cậy, bảo toàn trạng thái và liên kết booking; chỉ mở lại sau khi đối soát đầy đủ. Nếu không xác minh được trạng thái, giữ sự cố mở. Sau khôi phục, kiểm tra lại SeatMap, bao gồm cả các dòng thiếu; suất draft chỉ kiểm tra bằng truy vấn quản trị, không qua API công khai.

### 5.2. Quy Tắc Cặp Ghế Đôi (Couple Seat Rule)

- Trong bảng `seats`, ghế đôi được cấu hình theo từng cặp: Ghế $A$ có `couple_pair_id = B.id` và ngược lại.
- Migration A-05 sở hữu cột/FK `couple_pair_id`; C-01 sở hữu CHECK chặn ghế tham chiếu chính nó. API vẫn phải kiểm tra quan hệ hai chiều và chỉ chấp nhận cặp ghế hợp lệ, đối ứng.
- Khi kiểm tra danh sách `seatIds` gửi lên: Nếu tồn tại một ghế có `seat_type = 'couple'`, hệ thống kiểm tra bắt buộc phải có mặt cả `couple_pair_id` tương ứng trong payload. Nếu thiếu một trong hai ghế, backend từ chối với lỗi `400 VALIDATION_ERROR` (_"Ghế đôi phải được đặt nguyên cặp"_).

### 5.3. Cơ Chế Chống Trùng Lịch Chiếu Cùng Phòng (Overlap Conflict Validation)

- Suất chiếu của phim có thời lượng `duration_minutes` (`ends_at = starts_at + duration_minutes`). Phòng chiếu bị chiếm dụng từ `starts_at` đến `ends_at + cleaning_buffer_minutes` (mặc định buffer là **15 phút** dọn vệ sinh).
- Điều kiện giao thoa xung đột giữa suất mới ($S_{new}$) và suất đã có ($S_{existing}$) trong cùng phòng (sau khi khóa dòng `SELECT id FROM rooms WHERE id = :roomId FOR UPDATE`):
  $$S_{new}.starts\_at < S_{existing}.ends\_at + S_{existing}.cleaning\_buffer\_minutes \quad \text{AND} \quad S_{new}.ends\_at + S_{new}.cleaning\_buffer\_minutes > S_{existing}.starts\_at$$
- Backend truy vấn kiểm tra trước khi insert/update. Nếu phát hiện trùng, trả về mã lỗi `409 SHOWTIME_OVERLAP`.

### 5.4. Chống Thanh Toán Lặp Bằng `Idempotency-Key`

- Mọi request `POST /api/v1/payments/process` bắt buộc phải kèm header `Idempotency-Key` (UUIDv4).
- Database lưu `idempotency_key` với ràng buộc `UNIQUE`.
- Nếu Client gửi lại request với cùng `Idempotency-Key`:
  - Nếu payload giống hệt: Trả về ngay kết quả giao dịch đã thực hiện trước đó (không trừ tiền lần hai).
  - Nếu payload khác: Trả về lỗi `409 IDEMPOTENCY_CONFLICT`.

### 5.5. Chống Phát Hành Vé Trùng (Single Ticket per Booking Seat)

- Ràng buộc `UNIQUE(booking_seat_id)` trên bảng `tickets` đảm bảo trong mọi trường hợp (kể cả retry webhook hoặc gọi lặp endpoint), mỗi ghế trong đơn đặt chỉ có tối đa một vé điện tử được phát hành.
- D-07 xác thực QR hoặc manual credential bằng hash tương ứng (`qr_token_hash` hoặc `manual_code_hash`), không sử dụng Ticket UUID làm mã soát vé.
- Check-in khóa Booking trước Ticket, kiểm tra lại credential và trạng thái sau khi lấy khóa.
- Check-in thành công chuyển vé từ `valid` sang `used`, cập nhật `checked_in_at` và ghi một bản ghi `ticket_checkins` với `result = success` trong cùng transaction.
- Vé đã sử dụng bị từ chối với lỗi `409 TICKET_ALREADY_CHECKED_IN`. Credential cũ đã bị xoay bị từ chối với lỗi `404 TICKET_NOT_FOUND`.

### 5.6. Booking State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: create booking
    pending --> confirmed: payment succeeded
    pending --> cancelled: payment failed/cancel request
    pending --> expired: hold TTL 10 minutes elapsed
    confirmed --> cancelled: valid cancellation / eligible refund and ticket cancellation
    cancelled --> [*]
    expired --> [*]
    confirmed --> [*]
```

### 5.7. Seat State Machine

```mermaid
stateDiagram-v2
    [*] --> available
    available --> held: atomic hold (TTL 10 minutes)
    held --> sold: payment succeeded
    held --> available: payment failed, cancellation, or hold expiry
    sold --> available: eligible confirmed booking cancellation/refund
```

### 5.8. Payment State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: create payment attempt
    pending --> succeeded: simulator succeeds
    pending --> failed: simulator fails
    succeeded --> refunded: eligible cancellation/refund succeeds
    failed --> [*]
    refunded --> [*]
    succeeded --> [*]
```

Quy tắc chuyển trạng thái bắt buộc:

- Ghế chỉ chuyển `held -> sold` trong cùng transaction xác nhận thanh toán; đặt vé trùng ghế bị khóa bằng `SELECT ... FOR UPDATE`.
- Booking chỉ chuyển `pending -> confirmed` sau `payments.status = succeeded` và kiểm tra số tiền cùng booking/payment.
- Payment dùng `idempotency_key` duy nhất; retry cùng key/payload trả kết quả cũ, retry khác payload trả `409 IDEMPOTENCY_CONFLICT`.
- Hủy Booking chỉ hợp lệ với `confirmed`, chưa check-in và `starts_at - now >= 120 minutes`; sau refund thành công chuyển Booking `cancelled`, Payment `refunded`, Ticket `cancelled`, và Seat `available`.
- Cancellation và D-07 Check-in phải khóa theo thứ tự Booking rồi Ticket (các Ticket theo `id` tăng dần), sau đó đọc lại trạng thái. Cancellation phải ghi cancellation intent/outbox bền vững trước khi gọi Payment Service; intent đang chờ chặn check-in và retry hủy trùng.
- Refund dùng idempotency key `refund:<paymentId>`. Gọi Payment Service ngoài transaction DB; timeout được retry/reconcile cùng key. Chỉ khi provider xác nhận refund mới hoàn tất Payment/Booking/Ticket/Seat trong transaction mới; trong thời gian chờ không giải phóng ghế. Intent/outbox đã được khai báo trong các migration C02, C06 và C10; trạng thái runtime cần xác minh riêng.
- `refund_pending` bao gồm cả trạng thái đang xử lý và kết quả chưa xác định (timeout/lỗi mạng); không được đổi sang `failed` chỉ vì request lỗi hoặc hết thời gian chờ. Khi provider xác nhận refund, đổi intent sang `refunded`; D-07 tiếp tục chặn check-in cho đến khi transaction hoàn tất và intent thành `completed`.
- Chỉ dùng `failed` khi provider xác nhận cuối cùng rằng không có khoản refund nào được thực hiện. Khi đó cancellation bị từ chối, Booking giữ `confirmed`, Payment giữ `succeeded`, Ticket giữ `valid`, và check-in được phép. Nếu cần can thiệp sau trạng thái này, xử lý qua quy trình support/compensation được kiểm toán; không giữ guard khóa vé vô thời hạn.

### 5.9. Thanh Toán Thành Công Sau Khi Hết Hạn Giữ Ghế

- Callback `succeeded` phải khóa Booking và toàn bộ `showtime_seats` của Booking trong cùng transaction; chỉ xác nhận khi Booking còn `pending`, mọi ghế còn `held`, `held_by_booking_id` bằng Booking và `hold_expires_at > NOW()`.
- Nếu Booking đã `expired` hoặc có ghế hết hạn/được gán lại, transaction không đổi ghế sang `sold`, không chuyển Booking sang `confirmed` và không phát hành Ticket. Core trả `409 BOOKING_HOLD_EXPIRED` hoặc `409 SEAT_HOLD_LOST`.
- Payment Service giữ giao dịch ở `succeeded` cho đến khi nhà cung cấp xác nhận hoàn đủ tiền. Refund dùng idempotency key ổn định `refund:<paymentId>`; tiến trình reconciliation retry callback/refund khi lỗi mạng hoặc refund provider thất bại. Chỉ sau khi refund thành công mới cập nhật `payments.status = refunded` và `refunded_at`; không phát hành Ticket ở bất kỳ bước nào của nhánh này.

### Ticket Design – D-03

Thiết kế chi tiết Ticket/Check-in, state machine,
Booking-to-Ticket contract và các quyết định QR
được theo dõi tại `docs/ticket-design.md`.

Các thay đổi schema trong tương lai phải sử dụng
Knex migration mới, không chỉnh sửa migration Foundation.
