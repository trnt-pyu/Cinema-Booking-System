# Báo cáo bảo mật module Auth (RA-35)

**Phạm vi:** đăng ký, xác thực email, đăng nhập, refresh, đăng xuất, access token, phân quyền theo vai trò và phạm vi rạp (Role A).
**Code:** `main` `b0d033c`, ngày 2026-12-06. **Người viết và chạy kiểm thử:** Role A (tác giả của module), chưa có người kiểm tra độc lập. Đây là rà soát bằng đọc mã và chạy test của nhóm, **không phải penetration test**.
**Liên quan:** [testing.md §8](testing.md) (bảng test chi tiết), [a06-auth-cinema.md](a06-auth-cinema.md), PR mở #113 (IDOR), #132 (không lộ email), #133 (đặt lại mật khẩu).

## 1. Cơ chế hiện có và bằng chứng

| Hạng mục | Cách làm (đã đối chiếu với mã) | Bằng chứng kiểm thử |
| --- | --- | --- |
| Lưu mật khẩu | `scrypt` với salt ngẫu nhiên 16 byte; so sánh `timingSafeEqual` (`auth.service.js`) | `auth.service.test.js`, `auth.db-check.mjs` (không có `password_hash` trong phản hồi) |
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
| 2 | **Đăng nhập email lạ nhanh hơn email có thật:** trước đây `auth.service.js` bỏ qua `scrypt` khi không tìm thấy user, nên thời gian phản hồi lộ sự tồn tại của tài khoản | Thấp đến trung bình | **Đã sửa (#139):** email lạ xác minh với một hash giả cố định cùng tham số, đúng một lần `scrypt` kể cả request đầu tiên. Đo trong tiến trình (DB giả, 40 lần, trung vị): chênh 64,6 ms trước, 0,3 ms sau; không đo qua mạng/DB thật, không tuyên bố loại bỏ hoàn toàn timing enumeration
| 3 | **Mã xác thực 6 chữ số chỉ bị giới hạn theo IP** (10 lần mỗi 15 phút), không giới hạn theo tài khoản và không vô hiệu mã sau N lần sai. Kẻ tấn công nhiều IP có thể thử nhiều mã trong 15 phút hiệu lực | Thấp đến trung bình | Chưa sửa; theo dõi ở issue #140. Cách sửa: đếm lần sai trên bản ghi mã, vô hiệu sau khoảng 5 lần |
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
