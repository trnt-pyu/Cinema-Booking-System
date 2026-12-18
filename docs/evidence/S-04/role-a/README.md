# S-04 (#46): Role A evidence

Run on 2026-12-17, Asia/Ho_Chi_Minh, at HEAD `8d57521056da97f8f1201cf0fc49432285f33e23` on branch `docs/S-04-role-a-evidence`. Local Linux x86_64 (Ubuntu kernel `7.0.0-48-generic`), Node `v24.22.3`, npm `11.19.1`, Docker `29.1.3`, PostgreSQL `17.12` (`postgres:17-alpine`). CI specifies Node `22.22.0`; this is not an exact Node-version reproduction or a CI run. Synthetic CI-equivalent application variables and a disposable local database were used; neither `CI` nor `GITHUB_ACTIONS` was set by this run.

| Run | Measured result | Full log |
| --- | --- | --- |
| Both `npm ci --ignore-scripts --no-audit --no-fund` installs | Both exit 0 | [backend](install-backend.txt), [frontend](install-frontend.txt) |
| Database readiness, migrations and seeds | 37 migrations, 3 seed files; both exit 0 | [database setup](database-setup.txt) |
| Five selected PostgreSQL integration files, `node --test --test-concurrency=1` | 25 passed, 0 failed, 0 skipped | [integration](integration.txt) |
| D-06 ticket lookup, `npm run test:d06:integration` | 1 passed, 0 failed, 0 skipped | [D-06](ticket-lookup-integration.txt) |
| Backend Vitest filename matches booking/cancel/ticket plus route authorization matrix | 17 files, 429 tests passed | [backend unit](backend-unit.txt) |
| Frontend Vitest account, tickets, booking and auth restore | 13 files, 173 tests passed | [frontend unit](frontend-unit.txt) |

D-06's package script runs one test file with `node --test`; it does not include an explicit `--test-concurrency=1` flag. It ran separately after the five-file run. All logs include run date and HEAD. See [acceptance map](acceptance-map.md) for named tests, specific Role A boundaries, and earlier browser evidence.

## Lệnh và danh sách file đã chạy

- Integration (5 file): `node --test --test-concurrency=1 tests/integration/booking.history-check.mjs tests/integration/booking.cancellation-check.mjs tests/integration/cancellation.intent-check.mjs tests/integration/s05.idor-check.mjs tests/integration/auth.security-check.mjs` (trong `backend/`, biến môi trường như CI, `TEST_DATABASE_URL` trỏ tới PostgreSQL tạm).
- D-06: `npm run test:d06:integration` (file `ticket.lookup-check.mjs`).
- Backend unit: `npm exec -- vitest run --reporter=verbose tests/*booking*.test.js tests/*cancel*.test.js tests/*ticket*.test.js tests/route-authorization-matrix.test.js`, 17 file: `tests/booking.cancellation.routes.test.js`, `tests/booking.cancellation.test.js`, `tests/booking.creation.test.js`, `tests/booking.history.test.js`, `tests/booking.hold.test.js`, `tests/booking.seat-map.test.js`, `tests/booking.seats.test.js`, `tests/booking.unit.test.js`, `tests/payment.cancellation.client.test.js`, `tests/route-authorization-matrix.test.js`, `tests/ticket.checkin-limit.test.js`, `tests/ticket.checkin.parser.test.js`, `tests/ticket.checkin.test.js`, `tests/ticket.contract.test.js`, `tests/ticket.issuance.test.js`, `tests/ticket.lookup.test.js`, `tests/ticket.unit.test.js`.
- Frontend: `npm exec -- vitest run --reporter=verbose src/features/account src/features/tickets src/features/booking src/features/auth/auth.restore.test.jsx`, 13 file: `src/features/account/booking.api.test.js`, `src/features/account/BookingPages.test.jsx`, `src/features/auth/auth.restore.test.jsx`, `src/features/booking/booking.api.test.js`, `src/features/booking/booking-flow.reducer.test.js`, `src/features/booking/booking.ui.test.jsx`, `src/features/booking/checkout.api.test.js`, `src/features/booking/SeatMap.test.jsx`, `src/features/booking/ShowtimeSeatMapPage.test.jsx`, `src/features/tickets/ticket.api.test.js`, `src/features/tickets/TicketDetailPage.test.jsx`, `src/features/tickets/ticket.routes.test.jsx`, `src/features/tickets/ticket.ui.test.jsx`.

## Failures, diagnostics and retries

- No selected test failed or was skipped. The backend suite nevertheless printed this diagnostic in a passing check-in rate-limit test (full stack in its log):

  > ValidationError: The 'X-Forwarded-For' header is set but the Express 'trust proxy' setting is false (default). This could indicate a misconfiguration which would prevent express-rate-limit from accurately identifying users. See https://express-rate-limit.github.io/ERR_ERL_UNEXPECTED_X_FORWARDED_FOR/ for more information.

  **Phân tích (2026-12-18, review Role D):** cảnh báo xuất hiện ở test `ticket.checkin-limit.test.js`, ca "is per account: changing IP or spoofing X-Forwarded-For does not reset it" ([backend-unit.txt](backend-unit.txt)). Test cố ý gửi header `X-Forwarded-For` giả tới app dựng bằng `createApp` mặc định (`trust proxy` tắt, chế độ `direct`). Cảnh báo do bộ giới hạn ingress `protectedIngress` (`backend/src/modules/ticket/ticket.routes.js:17`, dùng `rateLimit` với khóa IP mặc định) kiểm tra header; bộ giới hạn theo tài khoản (`ticket.routes.js:27`, khóa `user:<userId>`) không dùng IP. Theo mã, với `trust proxy` tắt Express bỏ qua header giả nên khóa IP vẫn là địa chỉ socket: đúng hành vi an toàn mà test khẳng định. Ở runtime cảnh báo chỉ xuất hiện nếu một request mang `X-Forwarded-For` tới Core khi `D09_PROXY_MODE` là `direct`; triển khai sau ingress phải đặt `D09_PROXY_MODE=trusted` và danh sách IP ingress chính xác (`backend/src/middleware/proxy-policy.js`), nếu không mọi khách sẽ bị gom về IP của proxy. Kết luận: **không phải lỗi mã**, là hệ quả của fixture test cộng cấu hình proxy; mình không tạo issue lỗi, nhưng cấu hình proxy trên môi trường triển khai cuối chưa được xác minh (Role D). Mình đã bỏ chữ "harmless" ở bản tóm tắt trước vì chưa có căn cứ lúc đó.
- PostgreSQL readiness probes during initialization returned `/var/run/postgresql:5432 - no response` and `/var/run/postgresql:5432 - rejecting connections`, then `/var/run/postgresql:5432 - accepting connections`; migration and seed were not retried.
- Temporary containers, volume and dependency directories were removed after the run.

## Limits

These local tests measure the Role A entry points, session recovery and selected ownership contracts identified in the map. They include mocked component and unit tests; they do not establish browser behavior on this revision. Browser, live HTTPS, staging, production, independent reviewer rerun, performance and coverage percentages: **not measured**. Checkout, hold, payment simulator, ticket issuance and email belong to other owners; their acceptance evidence must come from those owners. Issue #46's full text was not retrieved, so the map is based on the work items supplied in the request and local documentation, not a claim that its wording has been exhaustively verified.
