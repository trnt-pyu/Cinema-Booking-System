# Cinema Booking System

HCMUS · Web Application Development · React SPA + Express REST API + PostgreSQL.

> **Trạng thái phát triển:** Backend Auth/JWT, Cinema, Movie/Showtime/Report và Ticket issuance/lookup đã có implementation. D-07 bổ sung Staff Check-in và danh sách khán giả trên branch này. Auth UI và HttpOnly refresh cookie đã được tích hợp từ #89. A-07 quản lý phân công Staff/Manager, A-08 Auth Security và C-03 Seat Availability đã merge vào main. Booking/Payment và end-to-end vẫn đang được tích hợp; chưa phải release production. Xem GitHub Issues/PRs để biết trạng thái nghiệm thu.

## Yêu cầu môi trường

- Node.js **22.22.0 trở lên** (để dùng React Router 8).
- npm đi kèm Node.js, Git, Docker Desktop + Docker Compose V2.
- Cổng trống: `5173` (Frontend), `3000` (Backend), `5433` (PostgreSQL trên máy host).

## Chạy toàn bộ bằng Docker (khuyến nghị)

Từ thư mục gốc repository, chuẩn bị `.env` (chỉ sao chép nếu chưa tồn tại; chỉnh các secret phát triển riêng). Tạo key D-12 một lần, sau đó dùng cả hai env file khi chạy Compose:

```bash
node backend/scripts/d12-generate-keys.mjs --local
docker compose --env-file .env --env-file .env.d12.local up --build
```

Trên PowerShell, nếu chưa có `.env`, chạy `Copy-Item .env.example .env`; trên Bash chạy `cp .env.example .env`. Không tạo lại key nếu file đã tồn tại. Không export các biến D12 khác vào shell vì biến shell có thể ưu tiên hơn env file. Hai service chỉ nhận đúng private key của mình và public key của peer qua Compose. Không in nội dung env file, không commit credentials.

Đợi các service khởi động, sau đó truy cập:

| Địa chỉ | Ý nghĩa |
|---|---|
| http://localhost:5173 | React SPA (một số module vẫn đang phát triển) |
| http://localhost:5173/ui-showcase | Demo theme và UI elements |
| http://localhost:3000/api/v1/health | Kiểm tra Express đang chạy |
| http://localhost:3000/api/v1/ready | Kiểm tra kết nối PostgreSQL |
| http://localhost:3000/api/v1/movies | API danh sách phim |

Kiểm tra bằng PowerShell:

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/ready
```

Dừng: `docker compose --env-file .env --env-file .env.d12.local down`. Không dùng `docker compose down -v` nếu muốn giữ dữ liệu PostgreSQL.

## Chạy ứng dụng bằng Node.js (nếu đã có PostgreSQL)

Từ thư mục gốc, tạo một bộ key dành riêng cho native Node.js:

```bash
node backend/scripts/d12-generate-keys.mjs --local-native
```

Chỉ sao chép `backend/.env.example` thành `backend/.env` nếu chưa tồn tại; cấu hình DATABASE_URL và các secret local riêng, để trống bốn biến D12 trong file dùng chung. Không đặt private key của cả hai service vào file dùng chung hoặc export vào shell. Khi dùng các lệnh dưới đây, mỗi process chỉ nhận key file riêng.

Core (terminal thứ nhất, từ thư mục gốc):

```bash
cd backend
npm ci
npm run db:migrate
npm run db:seed
node --env-file=.env --env-file=../.env.d12.core.local --watch src/server.js
```

Payment (terminal thứ hai, từ thư mục gốc; thêm `CORE_SERVICE_URL=http://localhost:3000` vào `backend/.env` nếu chưa có):

```bash
cd backend
PORT=3001 node --env-file=.env --env-file=../.env.d12.payment.local --watch src/payment-server.js
```

Trên PowerShell, thay dòng chạy Payment bằng:

```powershell
$env:PORT = "3001"
node --env-file=.env --env-file=../.env.d12.payment.local --watch src/payment-server.js
```

Chạy Core và Payment ở hai terminal riêng; không đặt PORT=3001 cho terminal Core. Bỏ `--watch` nếu muốn chạy như `npm start` hoặc `npm run start:payment`.

Trong terminal khác:

```bash
cd frontend
npm ci
npm run dev
```

Nếu chạy backend ngoài Docker, `DATABASE_URL` trong `backend/.env` phải trỏ đến `localhost:5433` (PostgreSQL khởi tạo bằng Compose với `docker compose up db -d`). Frontend Vite proxy mặc định gọi `http://localhost:3000`.
Guest checkout còn yêu cầu `BOOKING_ACCESS_TOKEN_SECRET` là một chuỗi ngẫu nhiên dài riêng; không đưa secret này vào biến môi trường `VITE_*`.

## Chạy kiểm tra cục bộ

```bash
cd backend
npm run lint
npm run test:ci

cd ../frontend
npm run lint
npm run test:ci
npm run build
```

**Lưu ý về dependencies:** Repository đã có `frontend/package-lock.json` và `backend/package-lock.json`. Sử dụng `npm ci` để cài đặt đúng các phiên bản dependency được khóa trong hai file này.
Khi thêm hoặc cập nhật dependency, cần cập nhật `package.json` và `package-lock.json` tương ứng trong cùng Pull Request. GitHub Actions sử dụng `npm ci` để cài đặt dependencies khi chạy CI.

<!-- D08-STAGING-BEGIN -->
## Cloud staging (D-08)

> D-08 deploys the current React SPA and Core Express API, not a final production release. The integration baseline includes D-07 Staff Check-in (#88, merged into main at 8a71c8e), Auth, Cinema, Movie/Showtime and Ticket lookup. Consult Issues/PRs for the current module status. Booking/Payment, separate services and cross-role E2E must be integrated before final demo.

The initial preview used `a7990c4`. On 2026-11-29, Render redeployed the D-08 review runtime `ff75ebe` successfully; cloud smoke 28/28, header checks 8/8 and the six-movie catalog comparison passed. See [final cloud evidence](docs/evidence/D-08/role-b-review/cloud-final/README.md). Reviewer re-approval and final integrated business acceptance remain separate:

- Frontend: https://cinema-booking-staging.onrender.com/
- API health: https://cinema-booking-staging.onrender.com/api/v1/health
- Database readiness: https://cinema-booking-staging.onrender.com/api/v1/ready
- Swagger UI: https://cinema-booking-staging.onrender.com/docs/

Development uses the existing `docker-compose.yml`. Production-image rehearsal uses `docker-compose.staging.yml` and `deploy/staging/Dockerfile` (same-origin React + Core API). From the repository root:

```powershell
# Stage D-08 source before running the reproducible local QA.
node deploy/staging/local-qa.mjs "$env:TEMP/d08-local-smoke.txt"
```

The runner builds the production image in a disposable Compose project, validates PostgreSQL migration/seed safety and representative writes, transactions and constraints, runs expanded HTTP checks at each of three phases, and verifies complete tracked row snapshots after web and database container recreation. It cleans up only the disposable project. Use a fresh report path on subsequent runs.

Existing `.env.staging` is not used by the disposable QA runner; preserve it for manual local rehearsal. Initial public staging is preview-only (read-only catalog + health/readiness), not full Auth/Booking/Payment/QR E2E. See [Deployment guide](docs/deployment.md) and [D-08 evidence](docs/evidence/D-08/README.md). Never commit environment secrets.

**D-08 updated candidate:** integrates reviewed main `077d7b4` (A-07, A-08 and C-03). Preview now permits public C-03 seat snapshots (GET/HEAD only); selection does not hold seats or create bookings. Auth, booking writes, payment, attendees and internal routes stay closed. Historical cloud evidence above is unchanged. Final Preview runtime `2c080a4` was verified on 2026-12-04 (ICT): seven CI jobs passed, production-image smoke 40/40 x 3 (including C-03 HTTP 200), and Render cloud smoke 39/39 executed checks passed. Positive cloud SeatMap skipped because no future on-sale showtime existed. See [current final Preview evidence](docs/evidence/D-08/final-preview/README.md). Reviewer re-approval and full integrated acceptance remain pending.
<!-- D08-STAGING-END -->

## Module ownership

| Role | Chịu trách nhiệm |
|---|---|
| A | `backend/src/modules/auth`, `cinema` và `frontend/src/features/auth`, `cinema`; Design System |
| B | `backend/src/modules/movie`, `showtime` và `frontend/src/features/movies`; hai Layout |
| C | `backend/src/modules/booking` và `frontend/src/features/booking`; SeatMap preview |
| D | `backend/src/modules/ticket`, `docker-compose.yml`, Dockerfile, `.github/workflows`, môi trường |

Các module được tích hợp dần; kiểm tra issue/PR trước khi khẳng định hoàn tất.

## Customer/Guest Booking Cancellation (C-10)

- `POST /api/v1/bookings/:id/cancel` dùng JWT ownership cho Customer hoặc D-06 OTP riêng cho Guest, áp dụng policy tối thiểu 120 phút.
- Refund dùng durable intent và key ổn định `refund:<paymentId>`; timeout/lost response giữ trạng thái chờ và chỉ hoàn tất sau khi Payment xác nhận.
- `/account/bookings` là lịch sử Customer; Guest hủy từ `/tickets/detail` bằng OTP mới sau khi xem vé.
- API client Customer cho thao tác hủy được giữ để tích hợp UI A-11 (#117), chưa nối vào lịch sử hiện tại.
- D11 cancellation notification chỉ được gửi sau commit hoàn tất. Xem [C-10 technical notes](docs/c10-booking-cancellation.md) và [testing plan](docs/testing.md).

## Tài liệu

- [`docs/setup-day1-4.md`](docs/setup-day1-4.md): Checklist và thao tác từng ngày.
- [`docs/architecture.md`](docs/architecture.md): Cấu trúc API/Frontend/DB.
- [`docs/roles.md`](docs/roles.md): Phạm vi code từng người.
- [`docs/requirements.md`](docs/requirements.md): Yêu cầu và phạm vi Foundation.
- [`docs/decisions.md`](docs/decisions.md): Các quyết định còn cần chốt.
- [`docs/openapi.yaml`](docs/openapi.yaml): OpenAPI phác thảo API đang có.
- [`docs/api-contract.md`](docs/api-contract.md): API contract bước đầu.
- [`docs/database.md`](docs/database.md): Schema khởi tạo và cách mở rộng.
- [`docs/design-system.md`](docs/design-system.md): Thống nhất theme/style.
- [`docs/contributing.md`](docs/contributing.md): Git/PR/CI.
- [`docs/deployment.md`](docs/deployment.md): Docker và môi trường.
- [`docs/testing.md`](docs/testing.md): Cách kiểm thử.
- [`docs/booking-payment-ui.md`](docs/booking-payment-ui.md): Kiến trúc UI C-07, luồng checkout và ảnh bàn giao.

## Các hạng mục đang tích hợp

Booking/Payment, tích hợp A-07 trên cloud, E2E và triển khai production cần nghiệm thu theo issue tương ứng.

## Staff Check-in (D-07)

- `/admin/checkin`: Staff/Manager có phân công rạp; Auth UI A-06 đã tích hợp; E2E quản lý phân công A-07 trên cloud còn chờ.
- `POST /api/v1/tickets/check-in`: QR hoặc mã nhập tay có thể xoay vòng (`ctm_v1_…`), JWT và live cinema scope.
- Check-in kiểm tra cancellation intent từ #90 sau khi khóa Booking/Ticket và xác thực quyền rạp; `refund_pending` / `refunded` trả `409 CANCELLATION_IN_PROGRESS`. Không thay đổi D-06 QR lookup/rotation.
- `GET /api/v1/check-in/showtimes` và `GET /api/v1/showtimes/:id/attendees`: dữ liệu phân trang thuộc rạp được phân công.
- `backend`: `npm run test:integration` bao gồm bộ D-07; dùng PostgreSQL cô lập `cinema_test` qua `TEST_DATABASE_URL` và chạy migration trước. `npm run test:d06:integration` vẫn được giữ riêng.
- Camera cần localhost/HTTPS và quyền camera. Có nhập mã thủ công. Cấu hình JWT secret thực tế qua biến môi trường; không commit `.env`.
- [D-07 technical documentation](docs/d07-staff-checkin.md).

## Project Documentation

- [Google Docs – Cinema Booking Project Website](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing)

## D-09 — Security hardening

Core logging, request limits, CORS/error handling and internal-auth primitives: [security design](docs/d09-security.md). Test with `npm run test:d09` in `backend/`; replay verification uses PostgreSQL `cinema_test` and `npm run test:d09:integration`. See [verification evidence](docs/evidence/D-09/README.md). Local QA (28/11/2026): 11/11 command groups PASS. Historical evidence only; V4 integrates the official C-06 Payment routes from main. Final V4 runtime and cloud verification remain pending.

### D-12 service authentication

See [D-12 Phase 1](docs/d12-service-auth.md) for key provisioning, internal service scopes and verification.

## D13 technical verification (draft, #169)
From `backend/` after `npm ci`: `npm run openapi:check`, `npm run openapi:inventory`, `npm run openapi:generate`, `npm run openapi:lint`, `npm run openapi:lint:generated`, and `npm run test:coverage:report`. Coverage summary and LCOV are CI artifacts; the final 60% services/api mapping and threshold are not claimed by D13 alone. For an explicitly provisioned local demo database, `D13_DEMO_SEED=1` and an explicit `DATABASE_URL` enable `npm run db:seed:catalog` after migrations. This command refuses production, restricted runtime roles and non-local database hosts. Do not use it for production upgrades or QA fixtures. See [D13 technical compliance](docs/d13-technical-compliance.md). Full root three-service bootstrap remains dependent on #161; existing setup instructions are unchanged.
