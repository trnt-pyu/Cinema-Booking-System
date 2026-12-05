# C-04 — Seat hold: evidence và bàn giao

## Cập nhật PR sau khi đồng bộ A-07 — 30/11/2026

- Đã merge A-07 head `48d7fac` vào nhánh C-04 và giữ nguyên shared database-backed `authenticate`/`optionalAuthenticate`, gồm live role và `authorization_version`; không còn compatibility auth riêng của C-04.
- Đã bổ sung giới hạn nguyên tử 20 ghế hold đang hoạt động theo Customer hoặc guest email (case-insensitive), serialize bằng owner advisory lock để một identity không vượt quota khi chia nhiều request.
- Giới hạn Guest theo email không phải anti-abuse hoàn chỉnh vì client có thể đổi email. C-04 ghi rõ giới hạn này; rate limit theo IP/proxy cho `POST /bookings` phải được nghiệm thu trong #98 và không được suy diễn quota email thành khả năng chống giữ hết phòng.
- PostgreSQL advisory lock theo owner bảo toàn quota khi có request đồng thời; idempotent replay không tiêu thêm quota.
- `docker-compose.yml` truyền `BOOKING_ACCESS_TOKEN_SECRET`, nên Guest checkout có cùng cấu hình ở môi trường Compose.
- Lỗi 500 chỉ log event, `error.name` và `error.code`; không log payload, JWT, guest PII hoặc token.
- Validation local: backend lint PASS (chỉ cảnh báo có sẵn trong `coverage/`), backend unit 201/201 PASS; frontend lint, 153/153 test và build PASS; OpenAPI syntax và `docker compose config --quiet` PASS.
- PostgreSQL integration chưa chạy lại trong phiên local này vì Docker daemon không khả dụng. Cần CI rerun trên head được push để xác nhận full suite sau merge A-07 và quota mới.

## Earlier PR follow-up — 30/11/2026 — code HEAD `e456dbd6f90129f8889609e7ae23fa49f75e14da`

- Booking routes now invoke `optionalAuthenticate` before the controller. Guest fallback is allowed only when the Authorization header is absent; empty/malformed/invalid credentials are rejected.
- `Cache-Control: no-store` is set in the router before authentication so that early 401/403 responses carry the same cache protection as controller responses.
- The controller accepts only Customer for customer-owned booking actions and preserves repository/service ownership checks.
- The C-04 change that bound Access JWTs to `sessionId` has been removed. Auth Service token issuance and refresh behavior are restored to the `main` baseline; C-04 does not own a separate refresh-session lifecycle.
- **A-07 (#91) remains a hard merge dependency.** The current C-04 branch has a compatibility `optionalAuthenticate` export for the pre-A-07 baseline. When A-07 is integrated, retain A-07's database-backed implementation (including `authorization_version`, current role checks and role-restoration protection), then run create/release Booking regressions against it. Do not merge C-04 first or keep duplicate authentication logic.
- CI [run 46372430972](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46372430972): **PASS** — backend lint/unit (21 test files), frontend lint/unit/build (23 test files), PostgreSQL integration (49/49), D-06 PostgreSQL integration (1/1), OpenAPI and Compose config validation all passed.
- Docker Compose Smoke Test [run 46372430955](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46372430955): **PASS** — build/start services, health endpoints and required migrations/seed idempotency passed.
- The earlier CI failure on code HEAD `dab268a2` was caused by missing `Cache-Control: no-store` on responses returned early by optional auth. The router-level no-store middleware fixed it; this is covered by the passing PostgreSQL regression run above.
- Follow-up email verification: shared `authenticate` now selects live `users.email_verified` and rejects `false` with `401 UNAUTHORIZED`. C-04 integration creates an unverified Customer, submits a valid Bearer token, then verifies no Booking is created and the seat remains `available`.
- A-08 synchronization: shared authentication uses the canonical strict `^Bearer (\S+)$` parser; route-level Booking `strictAuthorization` was removed to avoid duplicate auth policy. `a08.security-check.mjs` is included in `test:integration` so strict parser/security regressions run with the C-04 suite.


## CI pass mới nhất — PR head `8173735`

[CI run 46300492993](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46300492993) và [Compose run 46300493006](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46300493006) đều PASS.

| Check | Kết quả |
| --- | --- |
| Backend lint/unit | PASS — 188/188 |
| Frontend lint/unit | PASS — 143/143 |
| Frontend production build | PASS |
| PostgreSQL integration | PASS — 45/45 |
| D-06 integration | PASS — 1/1 |
| OpenAPI syntax | PASS |
| Docker Compose config | PASS |
| Docker Compose smoke | PASS |

Head này đã khắc phục các lỗi CI merge import và class Tailwind. Regression mới bổ sung trong working tree hiện kiểm tra live account/role, session revocation, Guest token không được dùng cho Customer booking, duplicate combo, invalid/overflow amount và concurrent price snapshot. Backend lint và focused unit pass; các regression PostgreSQL mới cần CI rerun sau khi thay đổi được commit/push.

## Review follow-up local — 29/11/2026

Đã kiểm thử worktree chưa commit trên nền `c95d237f521288ca239d290f0cb254ae4b800e06`, không phải PR head `63cef5d`. Windows, Node.js `v24.12.0`; PostgreSQL `17-alpine` trên container tạm riêng, database mới `cinema_test`, đã dừng và xóa container sau test.

| Lệnh tại `backend` | Kết quả |
| --- | --- |
| `npm test` | PASS — 180/180. |
| `npm run lint -- --quiet` | PASS. |
| `npm run db:migrate` | PASS — 11 migrations. |
| `node --test tests/integration/booking.hold-check.mjs` | PASS — 21/21 theo Node test runner, gồm 20 subtest và test cha. |
| `npm run test:integration` | PASS — 55/55; bao gồm lại test C-04 và D-05/D-07. |
| `npm run test:d06:integration` | PASS — 1/1. |

Hai kết quả C-04 và full integration chồng lặp, không cộng lại. Test mới kiểm tra expiry/replay và trạng thái database, D-05 từ chối phát hành vé cho hold đã hết hạn, guest capability không hợp lệ, price update đồng thời, product trùng, giá âm và amount overflow.

Dấu vân tay SHA-256 của code/test được chạy:

| File | SHA-256 |
| --- | --- |
| `backend/src/modules/booking/booking.repository.js` | `2492d7ef917df3e945a7a65f3f8b19b9b5958b87b20263c066bded4773bbb323` |
| `backend/src/modules/booking/booking.schema.js` | `203d0a113dee79ac9545ebe45a5c9c1db5678c315e0705481ef4a49f800b6f9e` |
| `backend/tests/integration/booking.hold-check.mjs` | `9a9c7a939d814e9f0cce030cc1a7823cb41ef86d2e9cea3495cedd80135aa059` |
| `backend/tests/booking.hold.test.js` | `4069e8e29bd34b0d4916702a9067885d7945f82433ca6ff7bf4745cd2d532647` |

Các kết quả này là local, không phải artifact CI. [CI run 46273811081](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46273811081) PASS trên PR head `63cef5d`, bao gồm PostgreSQL 33/33 và D-06 1/1; không chứng nhận worktree local.

**Review follow-up bổ sung:** Booking dùng shared authentication để đối chiếu JWT với `users` hiện tại; tài khoản bị xóa, đổi role, chưa verified hoặc có `authorization_version` cũ trả `401`, lỗi lookup trả `503`. Refresh-session lifecycle tiếp tục thuộc canonical Auth policy; Booking và Payment không thêm `sessionId` vào Access Token. Regression bao phủ guest capability sai, expiration, lazy cleanup và D-05 không phát hành ticket cho expired Booking. C-03 #95 vẫn cần được merge theo thứ tự; concurrency trực tiếp với Payment confirmation thuộc C-06 và phải tiếp tục nghiệm thu trên PR tích hợp sau khi C-04 được review.

## Candidate trước review follow-up — 29/11/2026

- Issue [#27](https://github.com/trnt-pyu/Cinema-Booking-System/issues/27), PR [#102](https://github.com/trnt-pyu/Cinema-Booking-System/pull/102); dependency C-03: Issue [#26](https://github.com/trnt-pyu/Cinema-Booking-System/issues/26), PR [#95](https://github.com/trnt-pyu/Cinema-Booking-System/pull/95).
- Commit code được kiểm thử: `c95d237f521288ca239d290f0cb254ae4b800e06`, tree `e6e214574f8e0add5f55ddc0d3d97aea94a14fee`. Các thay đổi tài liệu evidence sau đó không thuộc tree này.
- Môi trường: Windows, Node.js `v24.12.0`, PostgreSQL `17-alpine` trên container tạm riêng, database mới `cinema_test`. Container tạm đã được dừng và xóa sau test. Không dùng database dev hoặc container hiện hữu.
- `DATABASE_URL` chỉ dùng cho migration; integration tests dùng `TEST_DATABASE_URL` trỏ đến database test riêng. Không lưu connection string hay secrets trong evidence.

| Lệnh tại `backend` | Kết quả |
| --- | --- |
| `npm run db:migrate` | PASS — 11 migrations trên database mới. |
| `node --test tests/integration/booking.hold-check.mjs` | PASS — 16/16 theo Node test runner: 15 subtest và test cha, 0 failed/skipped. |
| `npm run test:integration` | PASS — 50/50 theo Node test runner, 0 failed/skipped. Bao gồm lại C-04 và các suite liên quan C-03/D-07. |
| `npm run test:d06:integration` | PASS — 1/1. |

Các số đếm của test C-04 riêng và toàn bộ integration **chồng lặp, không cộng lại**. Trong test hai request đồng thời cho cùng ghế, một request nhận `201`, request kia `409`, và chỉ một hàng ghế ở trạng thái `held`. Các trường hợp khác gồm multi-seat khi một ghế held/sold, expiration và rebooking, cancel theo owner, idempotency, kiểm tra sau khi chờ lock và rollback sau khi đã ghi. Đây là kết quả local được ghi lại từ output của test runner, không phải artifact CI.

## CI lịch sử và giới hạn

- [CI run 46261870481](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46261870481): PASS, PR head `72a568419a7f973a1fa637b925c1e5dd67bdfc17` trước merge local; [job PostgreSQL integration](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46261870481/job/141343157706) PASS. Không dùng run này làm bằng chứng CI cho `c95d237` hoặc commit tài liệu sau đó.
- CI trên commit sau push, việc nghiệm thu dependency C-03 và re-review PR #102 vẫn đang chờ.
- [Review yêu cầu thay đổi](https://github.com/trnt-pyu/Cinema-Booking-System/pull/102#pullrequestreview-6102953203) nêu thêm các vấn đề về live authorization, expiration, thứ tự lock liên module, giá/amount và guest token. Các bài test ở trên không chứng minh các điểm đó đã được giải quyết.
- Cleanup hết hạn là lazy cleanup trong transaction tạo hold và chỉ commit nếu transaction đó thành công; không có worker nền. `GET` SeatMap không ghi database.

## Nội dung bàn giao Google Docs

### Tab 06 — Booking & Payment Flow

Sơ đồ sequence transaction (A và B dùng Idempotency-Key khác nhau):

```text
Client A -> API A: POST ghế X
Client B -> API B: POST ghế X
API A -> PostgreSQL: BEGIN; khóa suất chiếu
API B -> PostgreSQL: BEGIN; chờ khóa suất chiếu
API A -> PostgreSQL: cleanup; khóa và kiểm tra ghế X
API A -> PostgreSQL: ghi booking + held (TTL 10 phút); COMMIT
API A -> Client A: 201 pending
PostgreSQL -> API B: lấy được khóa; đọc ghế X đã held
API B -> PostgreSQL: ROLLBACK
API B -> Client B: 409 SEAT_ALREADY_HELD
```

Hai request cho cùng ghế phải chờ khóa cùng showtime; sau khi transaction đầu commit, transaction sau thấy ghế `held` và rollback với `409`. Tất cả ghế phải hợp lệ để transaction commit; lỗi bất kỳ rollback toàn bộ. Hold có TTL 10 phút. Cleanup chỉ xảy ra khi tạo hold mới và chỉ commit nếu transaction đó thành công; không có worker nền. GET SeatMap không ghi database. Sơ đồ chỉ mô tả luồng giữ ghế C-04, không chứng minh toàn bộ concurrency giữa Booking, Payment và Ticket. Sơ đồ Mermaid có tại [database.md](../../database.md).

### Tab 08 — Testing & Coverage

C-04, ngày 29/11/2026 — worktree chưa commit trên `c95d237`: Windows, Node.js v24.12.0, PostgreSQL 17-alpine trong container tạm với database `cinema_test` riêng. Migration: 11 PASS; `node --test tests/integration/booking.hold-check.mjs`: 21/21 PASS (20 subtest + test cha); `npm run test:integration`: 55/55 PASS; `npm run test:d06:integration`: 1/1 PASS. Test request đồng thời cho cùng ghế nhận một 201 và một 409. Test C-04 riêng nằm trong full suite, không cộng hai kết quả. Đây là integration tests, không phải tỷ lệ unit coverage.

CI hiện tại: https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/46300492993 — PASS trên PR head `8173735`. CI sau khi push các regression mới được bổ sung sẽ là artifact cần dùng cho re-review PR #102.
