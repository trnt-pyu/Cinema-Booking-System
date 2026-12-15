# Báo cáo bảo mật module Auth (RA-35)

**Phạm vi:** đăng ký, xác thực email, đăng nhập, refresh, đăng xuất, access token, phân quyền theo vai trò và phạm vi rạp (Role A).
**Code:** bản gốc `main` `b0d033c` (2026-12-06); **cập nhật 2026-12-13** cho candidate PR #170 (`feat/A-16-auth-notification-caller`, base là #161), đối chiếu từng dòng bên dưới với `main` sau #132/#133/#139/#140/#143/#162/#163/#167 và với #170. **Người viết và chạy kiểm thử:** Role A (tác giả của module); Role C và D đã review #170 nhưng chưa có kiểm tra độc lập toàn báo cáo. Đây là rà soát bằng đọc mã và chạy test của nhóm, **không phải penetration test**. Các mục 3–4 và các audit "mục 3/4/7" là **lịch sử** (đã đánh dấu); hiện trạng ở mục "A-16 ma trận bảo mật hiện hành" cuối tài liệu
**Liên quan:** [testing.md §8](testing.md) và mục "A-16 nghiệm thu" (bảng test chi tiết), [a06-auth-cinema.md](a06-auth-cinema.md), [bằng chứng trình duyệt](evidence/A-16/browser/README.md), issue #158, PR #170.

## 1. Cơ chế hiện có và bằng chứng

| Hạng mục | Cách làm (đã đối chiếu với mã) | Bằng chứng kiểm thử |
| --- | --- | --- |
| Lưu mật khẩu | `bcrypt` cost 12 trên `base64(HMAC-SHA384(mật khẩu, AUTH_PASSWORD_PEPPER))`, định dạng `bcrypt-hmac-sha384$v1$` (không cắt ở 72 byte, pepper ngoài DB); hash `scrypt` cũ vẫn xác minh được và được nâng lên bcrypt khi đăng nhập đúng nếu `AUTH_PASSWORD_HASH_WRITE=bcrypt`, so sánh `timingSafeEqual` cho hash cũ (`password.js`) | `auth.service.test.js`, `auth.password-hash.test.js`, `auth.db-check.mjs` (không có `password_hash` trong phản hồi) |
| Độ mạnh mật khẩu | 8 đến 128 ký tự, có chữ hoa, chữ thường và chữ số; email tối đa 254 (`auth.validation.js`) | `auth.validation.test.js` |
| Access token | JWT `HS256`, hết hạn 15 phút, kiểm tra `iss`, `aud`, `exp`; chỉ giữ trong bộ nhớ của trình duyệt | `auth.security.test.js` (sai chữ ký, hết hạn, sai claim, header `Authorization` sai dạng) |
| Thu hồi theo quyền | Mỗi request đọc lại `users.authorization_version` và role từ database; đổi role làm token cũ mất hiệu lực ngay | `a07.rbac-check.mjs`, `admin-user.routes.test.js` |
| Refresh token | Chuỗi ngẫu nhiên, chỉ lưu hash; cookie `HttpOnly`, `SameSite=Strict`, `Secure` khi `FRONTEND_ORIGIN` là https; hết hạn 7 ngày; **xoay vòng** mỗi lần dùng | `auth.cookie.test.js`, `auth.rollback-check.mjs`, `auth.security-check.mjs` |
| Phát hiện dùng lại refresh token | Token đã bị thu hồi mà vẫn được gửi lại thì thu hồi cả chuỗi con cháu; chuỗi đăng nhập khác không bị ảnh hưởng | `auth.security-check.mjs` |
| Ràng buộc phiên với tài khoản | `X-Session-User` phải khớp chủ của refresh token, sai thì 401 và không thu hồi cookie của người khác | `auth.security-check.mjs`, `auth.cookie.test.js` |
| CSRF và CORS | Login, refresh, logout yêu cầu `Origin` khớp chính xác `FRONTEND_ORIGIN` (thiếu Origin bị từ chối); CORS chỉ cấp cho origin đó kèm credentials | `auth.cors.test.js`, `auth.cookie.test.js` |
| Mã xác thực email | 6 chữ số do `crypto.randomInt`, hiệu lực 15 phút, dùng một lần; chỉ lưu HMAC-SHA256 với pepper | `auth.service.test.js`; `auth.flow02.test.js` (nhánh `test/A-13-flow02-unit`, chưa có PR) |
| Giới hạn tốc độ | Theo IP: đăng nhập 30 lần, đăng ký 5 lần, xác thực email 10 lần trong 15 phút; mọi API 600 lần mỗi phút; quá tải trả 429 hoặc 503 | `d09-integration.test.js` (Role D) |
| Phân quyền theo vai trò và rạp | Middleware đọc `staff_assignments` thật ở mỗi request; Manager/Staff không vượt rạp được phân công; Admin không tự hạ quyền, luôn còn ít nhất một Admin | `a07.rbac-check.mjs`, `a07.scope-check.mjs`, `ticket.checkin-check.mjs`; IDOR rộng hơn ở PR #113 |
| Dữ liệu vào | Zod ở mọi route Auth; truy vấn qua knex có tham số | `a08.security-check.mjs` (SQL injection, stored XSS trả về dạng JSON, không lộ secret/hash) |
| Cấu hình thiếu | Thiếu `AUTH_JWT_SECRET` thì Auth trả 503, không phát token | `auth.service.test.js` |

Kết quả chạy lại (Role A tự chạy): ngày 2026-12-06 backend 302/302 unit và PostgreSQL integration 100/100 trên `main` `b0d033c` (xem `docs/evidence/S-03/role-a/`); **ngày 2026-12-13 trên cây làm việc `ec6c149` của PR #170:** backend 737/737 unit (63 file), ESLint 0 lỗi, PostgreSQL 17 `npm run test:integration` 174/174 (2 lần), frontend 467/467 (41 file), ESLint sạch, build thành công, trình duyệt thật 29/29 ([bằng chứng](evidence/A-16/browser/README.md)).

## 2. Phát hiện và rủi ro còn lại

Mức độ do tác giả tự đánh giá cho một ứng dụng đồ án; chưa được ai xác nhận.

| # | Phát hiện | Mức | Trạng thái |
| --- | --- | --- | --- |
| 1 | **Đăng ký email đã tồn tại trả 409**, cho phép dò email đã có tài khoản | Trung bình | **Đã sửa (#132, đã merge):** luôn trả 202, email thông báo gửi cho chủ tài khoản, hạn mức 3 thông báo mỗi 15 phút mỗi người nhận (#170 giữ UUID slot ổn định để Notification chống gửi lại) |
| 2 | **Đăng nhập email lạ nhanh hơn email có thật:** trước đây `auth.service.js` bỏ qua `scrypt` khi không tìm thấy user, nên thời gian phản hồi lộ sự tồn tại của tài khoản | Thấp đến trung bình | **Đã sửa (#139):** email lạ xác minh với một hash giả cố định cùng tham số, đúng một lần `scrypt` kể cả request đầu tiên. Đo trong tiến trình (DB giả, 40 lần, trung vị): chênh 64,6 ms trước, 0,3 ms sau; không đo qua mạng/DB thật, không tuyên bố loại bỏ hoàn toàn timing enumeration. Từ #158, khi có pepper, email lạ, tài khoản scrypt và tài khoản bcrypt đều chạy một scrypt cộng một bcrypt.compare (đo không DB: trung vị 481–488 ms, p95 515–523 ms; số 64,6 ms ở trên là của bản scrypt-only)
| 3 | **Mã xác thực 6 chữ số chỉ bị giới hạn theo IP** (10 lần mỗi 15 phút), không giới hạn theo tài khoản | Thấp đến trung bình | **Đã sửa (#140):** cột `email_verification_tokens.failed_attempts` (CHECK 0..5); sau khi kiểm tra mật khẩu, mỗi mã sai tính vào mã còn hiệu lực mới nhất (dưới khóa dòng `users`), đủ 5 lần thì mã bị vô hiệu và vẫn trả `INVALID_CODE`. Sai mật khẩu không tính nên người ngoài không khóa được mã của Staff chưa xác thực. Còn lại: Staff chưa xác thực tự nhập sai 5 lần chưa có API cấp lại mã công khai
| 4 | **Không có khóa theo tài khoản khi đăng nhập sai nhiều lần**; chỉ có giới hạn theo IP (30 lần mỗi 15 phút) | Thấp | Chưa sửa; chấp nhận được với đồ án nếu mật khẩu đủ mạnh |
| 5 | **Bộ đếm giới hạn tốc độ nằm trong bộ nhớ của từng tiến trình**; chạy nhiều bản sao thì giới hạn nhân lên. Khóa là `req.ip`, đúng chỉ khi `trust proxy` cấu hình đúng sau reverse proxy | Thấp | Chưa sửa; cần kiểm tra cấu hình proxy thật ở staging (Role D) |
| 6 | **Đăng xuất không vô hiệu access token đang còn hạn** (tối đa 15 phút); chỉ đổi role hoặc đặt lại mật khẩu mới tăng `authorization_version` | Thấp | Chấp nhận có chủ đích; ghi trong testing.md §8.5 |
| 7 | Mật khẩu trên 128 ký tự đăng ký trước giới hạn sẽ không đăng nhập được | Thấp | Quên mật khẩu đã có (#133, đã merge); giới hạn độ dài giữ nguyên |
| 8 | **Khóa ký JWT, mã xác thực và mã đặt lại dùng chung bí mật cấu hình** | Thấp | **Giảm ở #170/#167:** `AUTH_VERIFICATION_PEPPER` (mã OTP/reset) và `AUTH_PASSWORD_PEPPER` phải riêng, ≥32 byte, khác `AUTH_JWT_SECRET`; Core từ chối khởi động ở production và ở runtime restricted nếu thiếu (`assertVerificationPepperForProduction`, `auth.config-production.test.js`); Payment/Notification không được nhận các biến này (`assertAuthRuntimeBoundary`, D). Còn lại: cấp và xoay khóa thật thuộc Role D |
| 9 | **`Secure` của cookie chỉ bật khi `FRONTEND_ORIGIN` là https** | Chưa xác minh | **Đã sửa ở #170:** một chính sách origin duy nhất (`trustedOrigin`) cho khởi động, CORS và cookie Auth; production không HTTPS thì Auth trả 503 `AUTH_NOT_CONFIGURED`, không đặt cookie (`auth.origin-policy.test.js`, 10 cấu hình). Chưa kiểm trên HTTPS thật: Role D xác nhận trên staging trước khi đóng #111 |

## 3. Chưa kiểm tra (LỊCH SỬ, 2026-12-06)

> **Không phải hiện trạng.** Danh sách này viết cho `main` `b0d033c`; nhiều mục đã được làm sau đó. Hiện trạng và phần còn thiếu của candidate #170 nằm ở mục ["A-16 ma trận bảo mật hiện hành"](#a-16-ma-trận-bảo-mật-hiện-hành-candidate-pr-170) ở cuối tài liệu.

- Trên staging hoặc cloud: chưa chạy bất kỳ kiểm tra bảo mật nào ngoài máy cục bộ.
- Kiểm tra thời gian phản hồi (phát hiện 2) và brute force mã xác thực (phát hiện 3) bằng thực nghiệm.
- Quyền sở hữu Booking và Ticket của Customer (IDOR của Booking): phụ thuộc C-08 (#129) và S-05 mở rộng (#113).
- Phụ thuộc có lỗ hổng (`npm audit`), cấu hình Helmet/CSP chi tiết, SMTP, Payment Service và `/internal/v1` (HMAC do Role D/C).
- Kiểm thử bảo mật bằng công cụ bên thứ ba (OWASP ZAP, fuzzing).

## 4. Việc nên làm tiếp (LỊCH SỬ, 2026-12-06)

> **Không phải hiện trạng.** Việc còn mở hiện nay được liệt kê ở mục "A-16 ma trận bảo mật hiện hành" và "Gate 3" bên dưới.

1. Role D: kiểm tra HTTPS/`Secure`, `trust proxy`, header bảo mật, cấp khóa và nghiệm thu Compose/Mailpit/SIGTERM trên staging (#161).
2. Role B: dataset nghiệm thu B12 (#168) rồi chạy lại các kịch bản trình duyệt A-16 trên dữ liệu đó.
3. Một thành viên khác chạy lại các script trong mục 1 để chuyển từ "tác giả tự chạy" sang "đã kiểm chứng độc lập".

## A-16 JWT configuration (local work)

User access-token issuance, Core verification and Payment verification reject an `AUTH_JWT_SECRET` shorter than 32 UTF-8 bytes at runtime, returning `AUTH_NOT_CONFIGURED` on protected paths. This does not change internal service-token authentication. Existing signature, algorithm, issuer, audience and expiry checks remain in place. Production browser, SMTP, CI, and PostgreSQL evidence have not been run for this change. The other A-16 acceptance gates remain open.

## A-16 refresh cookie and origin (local work)

The existing 48-byte random refresh tokens are stored as SHA-256 hashes; rotation marks the old token revoked, and replay revokes its descendants while independent login chains remain valid. Logout revokes the presented active session; password reset revokes all user sessions. There is no authenticated password-change or account-lock feature in this tree, so those future flows must revoke sessions when introduced. Access tokens remain in memory; reload recovery stores only the user ID in sessionStorage.

Login, refresh and logout now require an exact Origin, including when a trusted Referer is present. In production these endpoints fail closed with 503 `AUTH_NOT_CONFIGURED` for missing, invalid or HTTP frontend origin, including `STAGING_LOCAL`; forwarded headers cannot enable insecure cookies. Development HTTP remains supported. Production HTTPS cookies retain HttpOnly, Secure, SameSite=Strict and the auth path. CORS uses the exact configured origin and credentials. This changes the previous Referer-only behavior (403), and HTTP production cookie endpoints now return 503 rather than issuing insecure cookies. The existing production startup origin check remains in place. No browser, real SMTP, PostgreSQL or CI was run for this work; HTTPS deployment and proxy behavior still need independent verification.

## A-16 mục 3 — chính sách giới hạn theo route (audit lịch sử 2026-12-10, `main` + #133)

> Giữ nguyên làm lịch sử. Check-in đã có chính sách riêng và lạm dụng OTP đã sửa (#163) sau audit này; trạng thái hiện hành ở "A-16 ma trận bảo mật hiện hành".

Rà theo #158 mục "DoS theo user route". Chỉ ghi bảng audit, không đổi code: phần đã đạt giữ nguyên theo yêu cầu của issue.

| Yêu cầu | Hiện trạng | Bằng chứng | Kết luận |
| --- | --- | --- | --- |
| `pageSize`/`limit` ≤ 100 | movie 50, cinema 50, product 100, check-in 100, booking 100 (zod `.max`); `GET /admin/users` cố định 50/trang, `page` ≤ 100000 | `*.schema.js`, `admin-user.routes.js` | Đạt |
| Giới hạn body, 413 | `express.json({ limit: '100kb' })`, handler trả `413 PAYLOAD_TOO_LARGE` | `app.js:72-82`; `d09-security.test.js`, `health.test.js` | Đạt |
| 429 `login` 30, `register` 5, `verify-email` 10, `forgot-password` 5, `reset-password` 10 (mỗi 15 phút), `POST /bookings` 20/phút | `createRateLimiter` ở `app.js:63-69`, có `Retry-After` | `d09-security.test.js` (login), `d09-review-v2.test.js` (register, verify-email, booking), `auth.password-reset.test.js` (forgot, reset, thêm ở #133) | Đạt |
| Lạm dụng OTP | giới hạn theo IP có sẵn; giới hạn theo tài khoản làm ở #140 (PR riêng) | PR #163 | Phụ thuộc #163 |
| Lookup vé | giới hạn bền trong DB (`ticket_lookup_rate_limits`) | `ticket.*` PG tests | Đạt |
| Giữ ghế (hold) | trong giới hạn `POST /bookings` 20/phút theo IP và test 429 PG | `booking.hold-check.mjs` | Đạt |
| Check-in (`POST /tickets/check-in`) | **Đã có chính sách riêng (#170):** 120 request mỗi phút theo **tài khoản** đã xác thực (không theo IP nên đổi `X-Forwarded-For` không đặt lại được; 401/403 không tốn hạn mức; kho giới hạn có trần, đầy thì 503) | `ticket.checkin-limit.test.js` (5 test; bỏ limiter thì 5/5 đỏ) | Đạt; ngưỡng 120 do Role A đặt, Role C/D có thể chỉnh |

Không chạy: trình duyệt, CI, đo tải. Limiter dùng chung/phân tán và nén thuộc D12/D13, không đổi ở đây.

## A-16 mục 4 — authorize, phạm vi rạp và IDOR (audit lịch sử 2026-12-10, `main` + #133, đọc mã)

> Giữ nguyên làm lịch sử. Bảng bên dưới là **audit đọc mã**; bảng route × vai trò chạy được và kiểm tra bằng test nằm ở "A-16 ma trận bảo mật hiện hành".

Rà từng route trong `backend/src` và đối chiếu với test hiện có. Đây là audit đọc mã và ánh xạ test; **không** thăm dò từng route bằng request (black-box) và không đổi code.

| Nhóm route | Bảo vệ | Phạm vi theo rạp / sở hữu | Test hiện có |
| --- | --- | --- | --- |
| `POST/PATCH/DELETE` movies, cinemas, rooms, seats, products, `GET /admin/products` | `authenticate` + `requireRole('admin')` (`adminOnly`) | Toàn hệ thống (admin) | `a07.rbac-check.mjs`, `a07.scope-check.mjs` |
| `POST/PATCH` showtimes, prices | `adminOrManager` | `assertCinemaScope(actor, cinema_id)` trong `showtime.service.js` cho tạo/sửa/đổi trạng thái/giá, kể cả phòng đích | `s05.idor-check.mjs` (403 khi ghi vào rạp khác, đổi sang phòng rạp khác) |
| `GET /reports/revenue`, `/occupancy` | `authenticate` + `requireRole('admin','manager')` | `ReportService.verifyScope`: manager chỉ thấy `cinemaIds` được gán, rạp khác 403 | `s05.idor-check.mjs`, `a07.scope-check.mjs` |
| `GET /admin/bookings` | `requireRole('admin','manager')` | `BookingService.resolveCinemaScope` | `a07.scope-check.mjs` |
| `GET /bookings/me`, `GET /bookings/:referenceCode` | `authenticate` + `requireRole('customer')` | Booking của người khác trả **404 `BOOKING_NOT_FOUND`** (không phải 403) | `booking.history-check.mjs:328` (PG), `booking.history.test.js` |
| `POST /tickets/check-in`, `GET /showtimes/:id/attendees`, `GET /check-in/showtimes` | `checkinAuth` | Staff/manager lọc theo `staff_assignments` (`ticket.checkin.service.js`) | `ticket.checkin-check.mjs` |
| `GET/POST /admin/users` | `authenticate` + kiểm lại `role = admin` trong DB | Chỉ admin; tạo staff yêu cầu `cinemaIds` hợp lệ | `s05.idor-check.mjs` (403 cho customer) |
| `POST/DELETE /bookings` (hold), thanh toán | `strictAuthorization` + `optionalAuthenticate` (khách có token guest) | Gắn danh tính khách/guest; liên quan C10/D11/D12 | `booking.hold-check.mjs`, `payment.*` |
| Công khai (`GET` movies, cinemas, showtimes, prices, seat map) | Không cần đăng nhập, có chủ đích | DTO không chứa dữ liệu cá nhân | `*.test.js` từng module |

**Chưa kiểm / để ngỏ (trạng thái tại thời điểm audit 12/12; sau đó #143 đã merge `e2feb1f` và #163 đã merge `ee48d33`, chưa audit lại):** huỷ vé của khách (Role C chịu C10); quyền sở hữu của route thanh toán và guest token (thuộc Payment/D11/D12); ranh giới Knex bind/allowlist sort, DTO không lộ hash/token và lỗi không lộ stack chưa rà trong lượt này; không chạy trình duyệt hay CI. Không phát hiện route ghi nào thiếu guard vai trò trong danh sách trên.

## A-16 mục 7 — Knex bind, DTO, lỗi và quyền sở hữu thanh toán (audit lịch sử 2026-12-12, đọc mã, không sửa mã)

> Giữ nguyên làm lịch sử; kết luận về mã trả về khi truy cập booking của người khác đã được kiểm lại ở mục hiện hành.

**Phạm vi:** `grep` toàn bộ `backend/src` tìm `raw/whereRaw/orderByRaw/selectRaw/havingRaw`, `.first()/select('*')/returning('*')`, và nơi trả `error.message/stack`; đọc tay các điểm trúng.

| Hạng mục | Kết quả |
|---|---|
| SQL raw dùng đầu vào người dùng | Mọi giá trị người dùng đi qua bind `?` (`booking.repository.js` LIKE đã escape bằng `escapeLikePattern ... ESCAPE '!'`, `showtime.repository.js` overlap, `ticket.lookup.service.js` rate-limit chỉ nhận digest HMAC, advisory lock bind khóa). |
| Nội suy chuỗi vào SQL | 2 chỗ, đều không nhận đầu vào người dùng: `movie.repository.js` dùng `TIME_SLOT_CONDITIONS[timeSlot]` với `timeSlot` đã qua `z.enum([morning, afternoon, evening])` (bảng tra hằng); `payment.service.js` (`delayMs` khai báo ở dòng 275, nội suy ở dòng 290–292) là hằng số (5000 hoặc 60 000). Không phải lỗ hổng; nếu muốn thuần bind, đổi sang `make_interval(secs => ?)`, chưa đổi vì đây là mã Role C. |
| Sort/`orderBy` | Chỉ một chỗ nhận lựa chọn của người dùng: `booking.repository.js` (`sortBy`/`sortOrder`, khoảng dòng 584–613) ánh xạ qua bảng tra `BOOKING_SORT_COLUMNS` (không khớp thì dùng `createdAt`) và `sortOrder` chỉ nhận `asc` hoặc `desc`, nên tên cột không bao giờ đến từ chuỗi người dùng. Các `orderBy` còn lại là cột cố định. |
| DTO | Movie đi qua `toMovieDto`; admin user chỉ `select` `id,email,role,email_verified`; `password_hash` chỉ đọc trong `auth.service.js`, không trả ra response. Các `.first()` đầy đủ hàng nằm trong service nội bộ. |
| Lỗi | Lỗi miền (`*Error`) trả `code/message` định nghĩa sẵn, `details: null`; lỗi không biết đi vào handler `app.js` trả `INTERNAL_SERVER_ERROR` chung, không có stack/SQL. Không tìm thấy `error.stack` hoặc `error.detail` trong `src`. |
| Quyền sở hữu thanh toán | `POST /payments/process` yêu cầu actor (Customer JWT hoặc guest token) và chuyển `actor` cho Core; `GET /payments/:bookingId` chỉ Customer và gửi `userId/authVersion` cho Core. Việc so sánh chủ booking nằm ở Core (404 `BOOKING_NOT_FOUND` trong `payment-confirmation.service.js`, `booking.repository.js`, `booking.cancellation.service.js`), có test sẵn ở các suite booking/payment. |

**Chưa kiểm:** không chạy thêm test nào cho mục này, không dò runtime hay CI; chưa thử gửi token guest của booking khác vào Payment thật (cần PG + hai service); huỷ vé của khách (#143) và Notification/reissue không thuộc phạm vi.

## A-16 nghiệm thu (#158): ma trận 3 gate, cập nhật 2026-12-13 trên PR #170

**Cây làm việc:** candidate cuối của #170 (nhánh `feat/A-16-auth-notification-caller`, base #161 đã merge vào; SHA chính xác, lệnh và số đếm của từng lần chạy ghi trong PR body và ở từng dòng bên dưới). Cột "Trạng thái" chỉ ghi **Đạt** khi có test/bằng chứng đã chạy; "Phụ thuộc" là việc của role khác; không có mục nào bị đánh dấu đạt nếu chưa chạy.

### Gate 1: công nghệ, validation, user-security

| Yêu cầu | Source | Test / bằng chứng | Trạng thái |
| --- | --- | --- | --- |
| bcrypt (mục 2.3), không cắt 72 byte, tương thích hash scrypt cũ | `auth/password.js`, `auth.service.js` (#167, ADR-017) | `auth.password-hash.test.js`, `auth.password-upgrade-check.mjs` (PG), `auth.config-production.test.js` | Đạt |
| cookie-parser, từ chối trùng/sai định dạng, cờ cookie, xoay vòng | `auth/auth.cookie.js` | `auth.cookie.test.js` (gồm cookie `j:` JSON, %-escape, tên giống) | Đạt |
| JWT ≥32 byte fail-closed ở mọi bên verify/ký, alg/iss/aud/exp | `config/auth.js`, `middleware/authenticate` | `auth.security.test.js`, `auth.config-production.test.js` (thiếu/ngắn/multibyte) | Đạt |
| Pepper OTP/reset riêng, fail-closed ở production | `config/auth.js` `assertVerificationPepperForProduction`, `server.js`, `d12-auth-runtime.js` | `auth.config-production.test.js` (7 trường hợp), `d12-auth-runtime.test.js` | Đạt (cấp khóa thật: Phụ thuộc Role D) |
| CSRF Origin, CORS chính xác, một nguồn `FRONTEND_ORIGIN` | `auth.cookie.js` dùng `trustedOrigin` (`middleware/api-hardening.js`) | `auth.origin-policy.test.js` (10 cấu hình: khởi động, CORS, cookie), `auth.cors.test.js`, `auth.cookie.test.js` | Đạt (HTTPS thật: Phụ thuộc Role D) |
| Refresh token băm, phát hiện dùng lại, thu hồi khi đổi/reset mật khẩu | `auth.service.js` | `auth.security-check.mjs`, `auth.rollback-check.mjs` (PG) | Đạt |
| Timing đăng nhập (#139), OTP theo tài khoản (#140) | #162, #163 (đã merge) | xem phát hiện 2 và 3 ở mục 2 | Đạt |
| OTP đăng ký, reset, account-exists, Staff resend qua Notification REST | `auth.service.js`, `auth.routes.js`, `user/admin-user.routes.js` (#170) | `auth.service.test.js`, `auth.compensation.test.js`, `auth.resend.test.js`, `auth.notification-caller-check.mjs` (14 ca PG: sau commit, 409 chưa xác nhận, bù trừ dưới khóa, hai lần thay thế đồng thời mọi thứ tự, Admin cập nhật xen giữa, quota, drain, Request ID) | Đạt phía Core; Mailpit/SIGTERM tích hợp: Phụ thuộc Role D (#161) |
| Admin UI gửi lại mã | `frontend/src/features/admin/AdminUsersPage.jsx` | `AdminUsersPage.test.jsx` (chỉ hiện cho tài khoản chưa xác thực không phải customer, 202/429/404/503, chống bấm đúp, hủy không gửi) | Đạt (chưa kiểm trình duyệt) |

### Gate 2: Zod dùng chung, không rò rỉ, form/route liên quan

| Cặp FE ↔ BE | Trạng thái | Bằng chứng |
| --- | --- | --- |
| auth, user, cinema/room/seat, booking guest, movie, product, showtime, price | **Dùng chung** `shared/validation/*.js` (factory nhận `z`, không import gì) | `backend/tests/shared-validation.test.js`, `auth.schema-parity.test.js`, `user.schema-parity.test.js`, `forms.schema-parity.test.js` (so sánh dữ liệu đã parse, biên và đầu vào sai); bỏ giới hạn tên phim thì parity đỏ |
| Ghế/combo trong payload đặt vé, tra cứu vé, check-in, thanh toán, report, seat-map, query/params | Không chia sẻ | Lý do trong `docs/testing.md` mục "A-16 Zod dùng chung FE/BE" (payload do server kiểm, hoặc client dựng simulator, hoặc chỉ server dùng) |
| Không import secret/Node-only vào SPA | Đạt | `shared-validation.test.js`; build FE không chứa `AUTH_JWT`; ảnh Docker backend, staging import được `shared` |
| Customer UI #117 (hủy booking) | Đạt phần đơn vị và trình duyệt (xem bên dưới) | `BookingPages.test.jsx` (51 test, đột biến bỏ chống bấm đúp thì đỏ), trình duyệt: hộp xác nhận, 1 request khi bấm đúp, 503 thật khi Payment tắt, **hủy thành công 200 và hoàn tiền với Payment Service thật**, 404 cho Customer khác |

### Gate 3: một PR, CI, bằng chứng thật, ma trận

| Hạng mục | Trạng thái |
| --- | --- |
| Một PR #170 (base #161, không PR A16 phụ) | Đạt |
| PostgreSQL thật | Đạt: 174/174 trên CI ở `2821f36`/`819eb8f` (Role D xác nhận cùng số ở `68cd809`); sau sửa IDOR 403→404 chạy lại cục bộ các suite bị đổi: `booking.hold-check.mjs`, `booking.cancellation-check.mjs`, `payment.process-check.mjs` 70/70 trên PostgreSQL 17 (`cinema_test`); toàn bộ danh sách `test:integration` do CI chạy trên head cuối |
| Trình duyệt thật (#111, #114, #117) | 79/79 đạt: 29 trên `ec6c149`, 30 trên `8e73174` và 20 lượt bổ sung 3 (`refund_pending` 202 với gián đoạn do proxy cắt cuộc gọi refund, tải lại vẫn thấy chờ hoàn tiền và không có nút hủy, rồi khôi phục tự hoàn tất; 404 cho 4 API IDOR qua HTTP thật). Chi tiết lượt 2 (Payment Service thật: hủy thành công 200, hoàn tiền, 404 cho người khác; phiên bị thu hồi/hết hạn, hai tab; Guest/Customer, tìm theo địa chỉ, lọc phim và suất chiếu theo UUID rạp kể cả rạp không có phim, bàn phím/focus), xem [README](evidence/A-16/browser/README.md); **chưa chạy:** kiểu "Payment đã hoàn tiền nhưng response bị mất" trong trình duyệt (chỉ có test PostgreSQL), Web Locks vắng, Chrome HTTPS thật, dataset B12 (D bảo không chờ B12) |
| Quota/body cap/pageSize | Đạt: mục "A-16 mục 3" bên trên; check-in có chính sách riêng |
| Authorize/cinema scope/IDOR, DTO, lỗi, XSS | Đạt theo audit đọc mã mục 4 và 7 cộng `a07.rbac-check.mjs`, `s05.idor-check.mjs`, `a08.security-check.mjs`; XSS: không có `dangerouslySetInnerHTML`/`innerHTML` trong `frontend/src` và `backend/src` (grep 2026-12-13); chưa dò black-box từng route |
| CI/CodeQL trên HEAD cuối của #170 | 12/12 Actions checks xanh ở `68cd809` (trước sửa IDOR); chạy lại sau push này, **không** coi là đạt cho tới khi xanh. **CodeQL:** chỉ có lượt quét trên `refs/pull/161/head` và `main`, không có lượt nào cho #170 (base không phải `main`); `alerts?pr=170` trả 0 alert mở nhưng đó không phải bằng chứng đã quét. Đã hỏi Role D chọn cách chứng minh; Role A không dismiss alert |
| Compose + Mailpit, restricted Auth, SIGTERM tích hợp | Chưa chạy bởi Role A; thuộc Role D trên #161 |
| Benchmark DB/HTTP, B11/B12 dataset | Chưa chạy; thuộc B/D |

## A-16 ma trận bảo mật hiện hành (candidate PR #170)

**Phạm vi và cách đọc.** Đây là hiện trạng của nhánh `feat/A-16-auth-notification-caller` (base #161). Mọi ô "Đạt" trỏ tới một test chạy được; ô nào chỉ là audit đọc mã thì ghi "đọc mã". Các mục 3–4 và audit "mục 3/4/7" phía trên là lịch sử. Đây vẫn là rà soát của nhóm, **không phải penetration test**, và chưa có kiểm tra độc lập.

### 1. Route × vai trò (Core, chạy trên middleware thật)

Test: [`backend/tests/route-authorization-matrix.test.js`](../backend/tests/route-authorization-matrix.test.js) (315 ca). Mỗi route trong bảng được gọi lần lượt với Guest và bốn token (Customer, Staff, Manager, Admin); ô `✓` là "qua được guard" (handler có thể trả lỗi khác sau đó), `401` là `UNAUTHORIZED`, `403` là `FORBIDDEN_ROLE`. Test còn quét mã nguồn `*routes*.js` và **đỏ nếu có route mới chưa nằm trong bảng**, nên bảng không thể lệch với code. Bỏ guard admin của `movie.routes.js` thì 9 ca đỏ; thêm một route chưa khai báo thì ca quét đỏ (đã chạy cả hai, rồi khôi phục).

| Nhóm route | Guest | Customer | Staff | Manager | Admin |
| --- | --- | --- | --- | --- | --- |
| Công khai: `GET /health`, `/ready`, `/cinemas*`, `/rooms*`, `/movies*`, `/showtimes*`, `/prices`, `/products`, `/showtimes/:id/seats`; `POST /auth/{register,login,verify-email,refresh,logout,forgot-password,reset-password}`; `POST /tickets/lookup/{request,verify}`, `GET /tickets/lookup` (410) | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /users/me` | 401 | ✓ | ✓ | ✓ | ✓ |
| Đặt, giữ ghế, hủy: `POST /bookings`, `DELETE /bookings/:id/hold`, `POST /bookings/:id/cancel` | ✓ (token khách) | ✓ | 403 | 403 | 403 |
| Lịch sử của tôi: `GET /bookings/me`, `GET /bookings/:referenceCode` | 401 | ✓ | 403 | 403 | 403 |
| Soát vé: `POST /tickets/check-in`, `GET /showtimes/:id/attendees`, `GET /check-in/showtimes` | 401 | 403 | ✓ | ✓ | **403** |
| `GET /admin/bookings`, `GET /reports/{revenue,occupancy}`, `POST /showtimes`, `PATCH /showtimes/:id`, `PATCH /showtimes/:id/status`, `POST /prices`, `PATCH /prices/:id` | 401 | 403 | 403 | ✓ | ✓ |
| Quản trị: `POST/PATCH/DELETE` cinemas, rooms, seats, movies; `/admin/products*`; `/admin/users*` (gồm `PUT/PATCH /:id`, `POST /:id/resend-verification`) | 401 | 403 | 403 | 403 | ✓ |

Ghi chú vận hành đã được test khẳng định:
- Route đặt/giữ/hủy dùng `optionalAuthenticate`: **không có header** là Guest; header sai (`Bearer not-a-jwt`, `Basic …`, `Bearer`) luôn 401, không bao giờ hạ xuống Guest.
- Vai trò được đọc lại từ database ở mỗi request: token ký `admin` nhưng database đã đổi thành `customer` thì 401.
- Admin **không** soát vé (403): chỉ Staff/Manager, và phạm vi rạp lấy từ `staff_assignments` (`ticket.checkin-check.mjs`).
- Manager chưa được gán rạp bị 403 `FORBIDDEN_CINEMA_SCOPE`; thân phản hồi 403 không chứa stack, hash hay token.
- Loại khỏi bảng vì thuộc service/bề mặt khác, có test riêng: Payment Service (`/payments/*`: `payment.routes.test.js`, `refund-client.test.js`), route nội bộ HMAC `/internal/v1/*` (`payment.confirmation.test.js`, `payment.internal-signing.test.js`, `d12-service-token.test.js`), trang chia sẻ `/share/movies/:id` (`share.test.js`).
- Phạm vi rạp của Manager/Staff và IDOR theo dữ liệu (không chỉ theo vai trò) vẫn do test PostgreSQL: `a07.rbac-check.mjs`, `a07.scope-check.mjs`, `s05.idor-check.mjs`, `ticket.checkin-check.mjs`. Các script này chạy tay với PostgreSQL thật, không nằm trong CI mặc định.

### 2. Quyền sở hữu, IDOR và mã trả về

| Tình huống | Mã hiện tại | Theo yêu cầu #158 (404 cho tài nguyên người khác) | Bằng chứng |
| --- | --- | --- | --- |
| Customer đọc booking của người khác (`GET /bookings/:referenceCode`) | 404 `BOOKING_NOT_FOUND` | Đạt | `booking.history-check.mjs` (PostgreSQL), `booking.history.test.js` |
| Hủy booking của người khác (`POST /bookings/:id/cancel`) | 404 `BOOKING_NOT_FOUND`, giống booking không tồn tại | Đạt (từ `HEAD` sau commit sửa IDOR của PR #170; trước đó là 403 `INVALID_BOOKING_ACCESS`) | `booking.cancellation.routes.test.js`, `booking.cancellation-check.mjs` (PostgreSQL, ca "foreign Customer") |
| Chưa đăng nhập vào route cần đăng nhập | 401 `UNAUTHORIZED` | Đạt (tách khỏi 403) | `route-authorization-matrix.test.js` |
| Đã đăng nhập sai vai trò | 403 `FORBIDDEN_ROLE` | Đạt (tách khỏi 401/404) | `route-authorization-matrix.test.js`, `admin-user.routes.test.js` |
| Giữ ghế: nhả lượt giữ của người khác (`DELETE /bookings/:id/hold`) | 404 `BOOKING_NOT_FOUND` cho Customer khác và cho Guest gọi booking của tài khoản; **403 `BOOKING_FORBIDDEN` chỉ còn khi Guest thiếu/sai capability token trên booking Guest** (lỗi thông tin xác thực, không phải quyền sở hữu) | Đạt | `booking.hold-check.mjs` (PostgreSQL: ca "another Customer gets the same 404 as a missing booking and the hold stays", ca guest-token trên booking Customer; mutation đưa về 403 thì đỏ) |
| Payment: xử lý/đọc thanh toán booking của người khác (`/payments/process`, `GET /payments/:bookingId` qua Core) | 404 `BOOKING_NOT_FOUND`, giống booking không tồn tại | Đạt | `payment.process-check.mjs` (PostgreSQL: Customer khác, guest token của booking khác, đọc booking người khác); mã đổi ở `payment-confirmation.service.js` |

Ba nhóm API trên (hủy, nhả giữ ghế, thanh toán) đã được đổi từ 403 sang 404 theo review của Role D (12:54, #170): chỉ đổi mã trả về khi không phải chủ sở hữu, không đổi vòng đời booking, không nới quyền; 401 và 403 `FORBIDDEN_ROLE` giữ nguyên. OpenAPI và `docs/api-contract.md` đã cập nhật. Role C/D cần xác nhận thay đổi này (file Booking/Payment thuộc phạm vi của họ).

### 3. Bằng chứng theo hạng mục (thành công và âm tính, theo route)

| Hạng mục | Route / bề mặt | Thành công | Âm tính |
| --- | --- | --- | --- |
| JWT | mọi route có `authenticate` | token đúng được chấp nhận ở từng vai trò (`route-authorization-matrix.test.js`) | sai chữ ký, hết hạn, sai `iss/aud`, thuật toán lạ, header sai dạng: `auth.security.test.js`; thiếu hoặc `AUTH_JWT_SECRET` < 32 byte thì 503 `AUTH_NOT_CONFIGURED`: `auth.config-production.test.js` |
| Refresh / cookie | `POST /auth/refresh`, `/auth/logout` | xoay vòng, cờ `HttpOnly`, `SameSite=Strict`, `Secure` ở HTTPS: `auth.cookie.test.js`, `auth.rollback-check.mjs` | cookie trùng/sai định dạng, token đã xoay bị dùng lại thì thu hồi cả chuỗi, `X-Session-User` sai: `auth.cookie.test.js`, `auth.security-check.mjs`. revoked, expired và hai tab cùng phiên (đăng xuất ở một tab) trên trình duyệt thật: [README bằng chứng, lượt bổ sung](evidence/A-16/browser/README.md) |
| OTP xác minh email | `POST /auth/verify-email`, `POST /admin/users/:id/resend-verification` | mã đúng một lần, HMAC với pepper riêng: `auth.service.test.js`, `auth.resend.test.js` | sai 5 lần thì vô hiệu, mã hết hạn, 429: `auth.verify-attempts-check.mjs` (PostgreSQL), `d09-review-v2.test.js` |
| Reset mật khẩu | `POST /auth/forgot-password`, `/auth/reset-password` | `auth.password-reset.test.js`, `auth.reset-check.mjs` | không phân biệt email lạ và email có thật, 429 theo IP và theo email |
| CSRF / CORS | `POST /auth/{login,refresh,logout}` | `Origin` khớp chính xác `FRONTEND_ORIGIN`: `auth.origin-policy.test.js` (10 cấu hình), `auth.cors.test.js` | thiếu/khác `Origin` thì 403 `FORBIDDEN_ORIGIN`; production không HTTPS thì 503 `AUTH_NOT_CONFIGURED`, không đặt cookie |
| DTO không lộ hash/token | `/auth/*`, `/users/me`, `/admin/users*`, movie, booking | `auth.db-check.mjs`, `a08.security-check.mjs`, `shared-validation.test.js` | phản hồi lỗi 403/503 không chứa stack, hash, token hay `database offline`: `route-authorization-matrix.test.js`, `admin-user.routes.test.js` |
| Injection | mọi route nhận tham số | tham số hóa qua knex; sort dùng bảng tra: audit "mục 7" (đọc mã) | `a08.security-check.mjs` (`' OR 1=1 --` ở email đăng nhập bị từ chối 400; các tham số khác chỉ đi qua knex có bind) |
| XSS | trang chia sẻ, SPA | `share.test.js` (payload `<script>`, `onerror`, dấu nháy và `\u2028` bị escape trong HTML chia sẻ), `a08.security-check.mjs` (tên rạp chứa `<img onerror>` lưu rồi trả về dạng chuỗi JSON) | SPA: payload `<script>`/`onerror` hiện thành chữ ở trang chi tiết phim (`frontend/src/features/movies/movie.xss.test.jsx`, mới), danh sách rạp (`CinemaListPage.test.jsx`, `cinema.ui.test.jsx`) và lịch sử booking (`BookingPages.test.jsx`). `trailerUrl` dạng `javascript:`/`data:` không chạy được vì React 19 chặn; test khóa hành vi này và đỏ nếu mô tả bị render như HTML (đã đột biến thử). Giới hạn: `trailerUrl`/`posterUrl` hiện chỉ giới hạn độ dài, không bắt buộc `http(s)` ở server; thêm ràng buộc là đổi contract của Movie, đề xuất cho Role B/C, **chưa làm** |
| 429 / 413 / pageSize | login 30, register 5, verify-email 10, forgot 5, reset 10 mỗi 15 phút; `POST /bookings` 20/phút; check-in 120/phút/tài khoản; body 100kb | `d09-security.test.js`, `d09-review-v2.test.js`, `auth.password-reset.test.js`, `ticket.checkin-limit.test.js` | 429 có `Retry-After`; 413 `PAYLOAD_TOO_LARGE`: `health.test.js`; pageSize tối đa 100 (zod `.max`) |

### 4. Cấu hình rollout bcrypt, pepper và những gì chưa có

- **Chế độ băm mật khẩu:** `AUTH_PASSWORD_HASH_READ` là `legacy` (mặc định) hoặc `dual`; `AUTH_PASSWORD_HASH_WRITE` là `scrypt` (mặc định) hoặc `bcrypt`. Ghi `bcrypt` cần `dual` và `AUTH_PASSWORD_PEPPER` (≥32 byte). Cấu hình sai thì Core không khởi động (`auth.config-production.test.js`). Lộ trình: bật `dual` + `scrypt` trước, kiểm tra, rồi bật ghi `bcrypt` (hash cũ nâng cấp khi đăng nhập đúng). Rollback về `scrypt` vẫn đăng nhập được hash bcrypt chỉ khi image cũ có bộ đọc kép; việc chuẩn bị image rollback thuộc Role D.
- **Pepper:** `AUTH_PASSWORD_PEPPER` (mật khẩu), `AUTH_VERIFICATION_PEPPER` (OTP/reset) và `AUTH_JWT_SECRET` phải khác nhau, ≥32 byte; thiếu `AUTH_VERIFICATION_PEPPER` thì Core không khởi động ở production và ở runtime restricted. Payment/Notification không được nhận các biến này. Cấp và xoay khóa thật thuộc Role D.
- **Chưa có tính năng, nên không có hành vi để kiểm:** đổi mật khẩu khi đã đăng nhập, khóa tài khoản sau nhiều lần sai (chỉ có giới hạn theo IP), thu hồi access token khi đăng xuất (token sống tối đa 15 phút, chấp nhận có chủ đích). Reset mật khẩu thu hồi mọi phiên refresh; khi các tính năng trên được thêm thì phải thu hồi phiên theo.
