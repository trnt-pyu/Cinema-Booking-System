# Báo cáo bảo mật module Auth (RA-35)

**Phạm vi:** đăng ký, xác thực email, đăng nhập, refresh, đăng xuất, access token, phân quyền theo vai trò và phạm vi rạp (Role A).
**Code:** `main` `b0d033c`, ngày 2026-12-06. **Người viết và chạy kiểm thử:** Role A (tác giả của module), chưa có người kiểm tra độc lập. Đây là rà soát bằng đọc mã và chạy test của nhóm, **không phải penetration test**.
**Liên quan:** [testing.md §8](testing.md) (bảng test chi tiết), [a06-auth-cinema.md](a06-auth-cinema.md), PR mở #113 (IDOR), #132 (không lộ email), #133 (đặt lại mật khẩu).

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

Kết quả chạy lại ngày 2026-12-06 (Role A tự chạy): backend 302/302 unit; PostgreSQL integration 100/100 trên `main` `b0d033c` kèm các nhánh S-03 và S-05 (xem `docs/evidence/S-03/role-a/` và [testing.md](testing.md)).

## 2. Phát hiện và rủi ro còn lại

Mức độ do tác giả tự đánh giá cho một ứng dụng đồ án; chưa được ai xác nhận.

| # | Phát hiện | Mức | Trạng thái |
| --- | --- | --- | --- |
| 1 | **Đăng ký email đã tồn tại trả 409**, cho phép dò email đã có tài khoản | Trung bình | Có bản sửa ở PR #132 (luôn trả 202, email thông báo gửi cho chủ tài khoản). Chưa merge |
| 2 | **Đăng nhập email lạ nhanh hơn email có thật:** trước đây `auth.service.js` bỏ qua `scrypt` khi không tìm thấy user, nên thời gian phản hồi lộ sự tồn tại của tài khoản | Thấp đến trung bình | **Đã sửa (#139):** email lạ xác minh với một hash giả cố định cùng tham số, đúng một lần `scrypt` kể cả request đầu tiên. Đo trong tiến trình (DB giả, 40 lần, trung vị): chênh 64,6 ms trước, 0,3 ms sau; không đo qua mạng/DB thật, không tuyên bố loại bỏ hoàn toàn timing enumeration. Từ #158, khi có pepper, email lạ, tài khoản scrypt và tài khoản bcrypt đều chạy một scrypt cộng một bcrypt.compare (đo không DB: trung vị 481–488 ms, p95 515–523 ms; số 64,6 ms ở trên là của bản scrypt-only)
| 3 | **Mã xác thực 6 chữ số chỉ bị giới hạn theo IP** (10 lần mỗi 15 phút), không giới hạn theo tài khoản | Thấp đến trung bình | **Đã sửa (#140):** cột `email_verification_tokens.failed_attempts` (CHECK 0..5); sau khi kiểm tra mật khẩu, mỗi mã sai tính vào mã còn hiệu lực mới nhất (dưới khóa dòng `users`), đủ 5 lần thì mã bị vô hiệu và vẫn trả `INVALID_CODE`. Sai mật khẩu không tính nên người ngoài không khóa được mã của Staff chưa xác thực. Còn lại: Staff chưa xác thực tự nhập sai 5 lần chưa có API cấp lại mã công khai
| 4 | **Không có khóa theo tài khoản khi đăng nhập sai nhiều lần**; chỉ có giới hạn theo IP (30 lần mỗi 15 phút) | Thấp | Chưa sửa; chấp nhận được với đồ án nếu mật khẩu đủ mạnh |
| 5 | **Bộ đếm giới hạn tốc độ nằm trong bộ nhớ của từng tiến trình**; chạy nhiều bản sao thì giới hạn nhân lên. Khóa là `req.ip`, đúng chỉ khi `trust proxy` cấu hình đúng sau reverse proxy | Thấp | Chưa sửa; cần kiểm tra cấu hình proxy thật ở staging (Role D) |
| 6 | **Đăng xuất không vô hiệu access token đang còn hạn** (tối đa 15 phút); chỉ đổi role hoặc đặt lại mật khẩu mới tăng `authorization_version` | Thấp | Chấp nhận có chủ đích; ghi trong testing.md §8.5 |
| 7 | **Chưa có chức năng quên mật khẩu**; mật khẩu trên 128 ký tự đăng ký trước giới hạn sẽ không đăng nhập được | Thấp | Có bản sửa ở PR #133. Chưa merge |
| 8 | **Khóa ký JWT, mã xác thực và mã đặt lại dùng chung bí mật cấu hình** (`AUTH_JWT_SECRET`, pepper); lộ một khóa ảnh hưởng nhiều thứ | Thấp | Chưa tách khóa; cần quản lý secret đúng ở staging và production |
| 9 | **`Secure` của cookie chỉ bật khi `FRONTEND_ORIGIN` là https**; chưa kiểm chứng trên HTTPS thật | Chưa xác minh | Đã bổ sung fail-closed ở A-16 bên dưới; Role D vẫn cần kiểm tra HTTPS thật trên staging trước khi đóng #111 |

## 3. Chưa kiểm tra

- Trên staging hoặc cloud: chưa chạy bất kỳ kiểm tra bảo mật nào ngoài máy cục bộ.
- Kiểm tra thời gian phản hồi (phát hiện 2) và brute force mã xác thực (phát hiện 3) bằng thực nghiệm.
- Quyền sở hữu Booking và Ticket của Customer (IDOR của Booking): phụ thuộc C-08 (#129) và S-05 mở rộng (#113).
- Phụ thuộc có lỗ hổng (`npm audit`), cấu hình Helmet/CSP chi tiết, SMTP, Payment Service và `/internal/v1` (HMAC do Role D/C).
- Kiểm thử bảo mật bằng công cụ bên thứ ba (OWASP ZAP, fuzzing).

## 4. Việc nên làm tiếp

1. Merge #132 và #133, rồi cập nhật báo cáo này.
2. Sửa phát hiện 2 (một dòng, có test) và phát hiện 3 nếu nhóm muốn; mỗi cái cần Issue riêng.
3. Role D kiểm tra `Secure` cookie, `trust proxy` và header bảo mật trên staging.
4. Nhờ một thành viên khác chạy lại các script trong mục 1 để chuyển trạng thái từ "tác giả tự chạy" sang "đã kiểm chứng độc lập".

## A-16 JWT configuration (local work)

User access-token issuance, Core verification and Payment verification reject an `AUTH_JWT_SECRET` shorter than 32 UTF-8 bytes at runtime, returning `AUTH_NOT_CONFIGURED` on protected paths. This does not change internal service-token authentication. Existing signature, algorithm, issuer, audience and expiry checks remain in place. Production browser, SMTP, CI, and PostgreSQL evidence have not been run for this change. The other A-16 acceptance gates remain open.

## A-16 refresh cookie and origin (local work)

The existing 48-byte random refresh tokens are stored as SHA-256 hashes; rotation marks the old token revoked, and replay revokes its descendants while independent login chains remain valid. Logout revokes the presented active session; password reset revokes all user sessions. There is no authenticated password-change or account-lock feature in this tree, so those future flows must revoke sessions when introduced. Access tokens remain in memory; reload recovery stores only the user ID in sessionStorage.

Login, refresh and logout now require an exact Origin, including when a trusted Referer is present. In production these endpoints fail closed with 503 `AUTH_NOT_CONFIGURED` for missing, invalid or HTTP frontend origin, including `STAGING_LOCAL`; forwarded headers cannot enable insecure cookies. Development HTTP remains supported. Production HTTPS cookies retain HttpOnly, Secure, SameSite=Strict and the auth path. CORS uses the exact configured origin and credentials. This changes the previous Referer-only behavior (403), and HTTP production cookie endpoints now return 503 rather than issuing insecure cookies. The existing production startup origin check remains in place. No browser, real SMTP, PostgreSQL or CI was run for this work; HTTPS deployment and proxy behavior still need independent verification.

## A-16 mục 3 — chính sách giới hạn theo route (audit 2026-12-10, `main` + #133)

Rà theo #158 mục "DoS theo user route". Chỉ ghi bảng audit, không đổi code: phần đã đạt giữ nguyên theo yêu cầu của issue.

| Yêu cầu | Hiện trạng | Bằng chứng | Kết luận |
| --- | --- | --- | --- |
| `pageSize`/`limit` ≤ 100 | movie 50, cinema 50, product 100, check-in 100, booking 100 (zod `.max`); `GET /admin/users` cố định 50/trang, `page` ≤ 100000 | `*.schema.js`, `admin-user.routes.js` | Đạt |
| Giới hạn body, 413 | `express.json({ limit: '100kb' })`, handler trả `413 PAYLOAD_TOO_LARGE` | `app.js:72-82`; `d09-security.test.js`, `health.test.js` | Đạt |
| 429 `login` 30, `register` 5, `verify-email` 10, `forgot-password` 5, `reset-password` 10 (mỗi 15 phút), `POST /bookings` 20/phút | `createRateLimiter` ở `app.js:63-69`, có `Retry-After` | `d09-security.test.js` (login), `d09-review-v2.test.js` (register, verify-email, booking), `auth.password-reset.test.js` (forgot, reset, thêm ở #133) | Đạt |
| Lạm dụng OTP | giới hạn theo IP có sẵn; giới hạn theo tài khoản làm ở #140 (PR riêng) | PR #163 | Phụ thuộc #163 |
| Lookup vé | giới hạn bền trong DB (`ticket_lookup_rate_limits`) | `ticket.*` PG tests | Đạt |
| Giữ ghế (hold) | trong giới hạn `POST /bookings` 20/phút theo IP và test 429 PG | `booking.hold-check.mjs` | Đạt |
| Check-in (`POST /tickets/check-in`) | chỉ có limiter chung 600 request/phút theo IP; sau xác thực staff, mã QR entropy cao | `app.js:45`, `ticket.routes.js:15` | **Chưa có chính sách riêng** — cần quyết định ngưỡng với Role C/D (nhiều nhân viên cùng IP rạp); không đặt số tùy ý |

Không chạy: trình duyệt, CI, đo tải. Limiter dùng chung/phân tán và nén thuộc D12/D13, không đổi ở đây.

## A-16 mục 4 — authorize, phạm vi rạp và IDOR (audit 2026-12-10, `main` + #133)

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

## A-16 mục 7 — Knex bind, DTO, lỗi và quyền sở hữu thanh toán (audit 2026-12-12, đọc mã, không sửa mã)

**Phạm vi:** `grep` toàn bộ `backend/src` tìm `raw/whereRaw/orderByRaw/selectRaw/havingRaw`, `.first()/select('*')/returning('*')`, và nơi trả `error.message/stack`; đọc tay các điểm trúng.

| Hạng mục | Kết quả |
|---|---|
| SQL raw dùng đầu vào người dùng | Mọi giá trị người dùng đi qua bind `?` (`booking.repository.js` LIKE đã escape bằng `escapeLikePattern ... ESCAPE '!'`, `showtime.repository.js` overlap, `ticket.lookup.service.js` rate-limit chỉ nhận digest HMAC, advisory lock bind khóa). |
| Nội suy chuỗi vào SQL | 2 chỗ, đều không nhận đầu vào người dùng: `movie.repository.js` dùng `TIME_SLOT_CONDITIONS[timeSlot]` với `timeSlot` đã qua `z.enum([morning, afternoon, evening])` (bảng tra hằng); `payment.service.js` (`delayMs` khai báo ở dòng 275, nội suy ở dòng 290–292) là hằng số (5000 hoặc 60 000). Không phải lỗ hổng; nếu muốn thuần bind, đổi sang `make_interval(secs => ?)`, chưa đổi vì đây là mã Role C. |
| Sort/`orderBy` | Chỉ một chỗ nhận lựa chọn của người dùng: `booking.repository.js` (`sortBy`/`sortOrder`, khoảng dòng 584–613) ánh xạ qua bảng tra `BOOKING_SORT_COLUMNS` (không khớp thì dùng `createdAt`) và `sortOrder` chỉ nhận `asc` hoặc `desc`, nên tên cột không bao giờ đến từ chuỗi người dùng. Các `orderBy` còn lại là cột cố định. |
| DTO | Movie đi qua `toMovieDto`; admin user chỉ `select` `id,email,role,email_verified`; `password_hash` chỉ đọc trong `auth.service.js`, không trả ra response. Các `.first()` đầy đủ hàng nằm trong service nội bộ. |
| Lỗi | Lỗi miền (`*Error`) trả `code/message` định nghĩa sẵn, `details: null`; lỗi không biết đi vào handler `app.js` trả `INTERNAL_SERVER_ERROR` chung, không có stack/SQL. Không tìm thấy `error.stack` hoặc `error.detail` trong `src`. |
| Quyền sở hữu thanh toán | `POST /payments/process` yêu cầu actor (Customer JWT hoặc guest token) và chuyển `actor` cho Core; `GET /payments/:bookingId` chỉ Customer và gửi `userId/authVersion` cho Core. Việc so sánh chủ booking nằm ở Core (`BOOKING_FORBIDDEN` 403 trong `payment-confirmation.service.js`, `booking.repository.js`), có test sẵn ở các suite booking/payment. |

**Chưa kiểm:** không chạy thêm test nào cho mục này, không dò runtime hay CI; chưa thử gửi token guest của booking khác vào Payment thật (cần PG + hai service); huỷ vé của khách (#143) và Notification/reissue không thuộc phạm vi.
