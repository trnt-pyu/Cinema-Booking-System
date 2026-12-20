# Cinema Booking System

HCMUS · Web Application Development · React SPA + Express REST API + PostgreSQL.

 > **Trạng thái:** A16, D11, D12 đã merge vào main qua #161. D13 hoàn thiện technical compliance; B11/B12, C09, D10 và release vẫn theo issue riêng. Không phải production release.

## Yêu cầu môi trường

- Node.js **22.22.0 trở lên** (để dùng React Router 8).
- npm đi kèm Node.js, Git, Docker Desktop + Docker Compose V2.
- Cổng trống: `5173` (SPA), `3000` (Core), `3001` (Payment), `8025` (Mailpit); `5433` chỉ dành cho legacy/native mode.

## Chạy toàn bộ bằng Docker (khuyến nghị)

Yêu cầu Docker Compose **2.24.4+**. Từ thư mục gốc:

```bash
docker compose up --build -d --wait
```

Cấu hình mặc định (`docker-compose.yml` + `docker-compose.override.yml`, project `cinema-demo`) khởi tạo khóa local ngẫu nhiên, hai PostgreSQL 17 databases, migrator riêng, seed catalog mẫu và ba runtime role restricted. Không cần tạo .env hoặc copy key thủ công. Core, Payment, Notification chạy độc lập; frontend không nhận DB credentials. Mailpit chỉ dùng local/demo, không gửi email thật.

| Địa chỉ local | Ý nghĩa |
|---|---|
| http://localhost:5173 | React SPA |
| http://localhost:3000/api/v1/health | Core liveness |
| http://localhost:3000/api/v1/ready | Core readiness |
| http://localhost:3001/api/v1/ready | Payment readiness |
| http://localhost:8025 | Mailpit (email OTP/reset/QR mẫu) |

Notification readiness nội bộ: `docker compose exec -T notification-service node -e "fetch('http://127.0.0.1:3002/api/v1/ready').then(r=>process.exit(r.ok?0:1))"`. Các database, Notification REST và SMTP không publish host port. Database và các khóa được giữ trong named volumes riêng; không in, sao chép sang frontend, hoặc commit nội dung volume. `docker compose down` giữ dữ liệu; `down -v` xóa toàn bộ dữ liệu/keys local demo, chỉ dùng khi chủ động reset demo.

Cổng mặc định 5173/3000/3001/8025 có thể đổi bằng FRONTEND_PORT/BACKEND_PORT/PAYMENT_PORT/D11_MAILPIT_PORT. `D13_DEMO_SEED=0` bỏ seed mẫu khi khởi tạo; B12 #168 đăng ký dataset thông qua `backend/db/catalog-seeds.cjs`. Khi cập nhật seed/migration, dừng runtime trước và chạy lại bootstrap (local demo), hoặc rebuild theo runbook. Không dùng default demo cho production.

**Legacy/native QA:** các lệnh explicit `docker compose -f docker-compose.yml ...` chỉ chạy baseline development cũ; D11/D12 overlay tests tiếp tục dùng explicit file list và provision riêng. Không xem legacy shared login là bằng chứng cách ly. Xem [deployment guide](docs/deployment.md) và [D13 acceptance](docs/d13-requirements-traceability.md).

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

Nếu chạy backend ngoài Docker, `DATABASE_URL` trong `backend/.env` phải trỏ đến `localhost:5433` (PostgreSQL khởi tạo bằng Compose với `docker compose -f docker-compose.yml up db -d`). Frontend Vite proxy mặc định gọi `http://localhost:3000`.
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

Default local demo uses the root Compose and its automatic override; explicit base file remains for legacy QA. Production-image rehearsal uses `docker-compose.staging.yml` and `deploy/staging/Dockerfile` (same-origin React + Core API). From the repository root:

```powershell
# Stage D-08 source before running the reproducible local QA.
node deploy/staging/local-qa.mjs "$env:TEMP/d08-local-smoke.txt"
```

The runner builds the production image in a disposable Compose project, validates PostgreSQL migration/seed safety and representative writes, transactions and constraints, runs expanded HTTP checks at each of three phases, and verifies complete tracked row snapshots after web and database container recreation. It cleans up only the disposable project. Use a fresh report path on subsequent runs.

Existing `.env.staging` is not used by the disposable QA runner; preserve it for manual local rehearsal. Initial public staging is preview-only (read-only catalog + health/readiness), not full Auth/Booking/Payment/QR E2E. See [Deployment guide](docs/deployment.md) and [D-08 evidence](docs/evidence/D-08/README.md). Never commit environment secrets.

**D-08 updated candidate:** integrates reviewed main `077d7b4` (A-07, A-08 and C-03). Preview now permits public C-03 seat snapshots (GET/HEAD only); selection does not hold seats or create bookings. Auth, booking writes, payment, attendees and internal routes stay closed. Historical cloud evidence above is unchanged. Final Preview runtime `2c080a4` was verified on 2026-12-04 (ICT): seven CI jobs passed, production-image smoke 40/40 x 3 (including C-03 HTTP 200), and Render cloud smoke 39/39 executed checks passed. Positive cloud SeatMap skipped because no future on-sale showtime existed. See [current final Preview evidence](docs/evidence/D-08/final-preview/README.md). Reviewer re-approval and full integrated acceptance remain pending.
<!-- D08-STAGING-END -->

## Module ownership

Nhóm hiện có 3 thành viên. Role A @thandan1241, Role B @ntnghia1612, Role D @trnt-pyu. Role C @ciroz217 đã rời nhóm. Role D nhận phần Booking/Payment còn lại và trực tiếp hoàn thiện S08. Giữ nguyên attribution của Role C trên các commit, PR và tài liệu lịch sử. Chưa có bằng chứng giảng viên chấp thuận ngoại lệ quy mô nhóm.

| Role | Chịu trách nhiệm |
|---|---|
| A | `backend/src/modules/auth`, `cinema` và `frontend/src/features/auth`, `cinema`; Design System |
| B | `backend/src/modules/movie`, `showtime` và `frontend/src/features/movies`; hai Layout |
| D | Booking, SeatMap, Payment, Checkout và lịch sử đặt vé, tiếp nhận phần việc còn lại từ C; `backend/src/modules/ticket`, `docker-compose.yml`, Dockerfile, `.github/workflows`, môi trường |

[CODEOWNERS](.github/CODEOWNERS) phân công review chéo. A do B hoặc D review, B do A hoặc D review, D do A hoặc B review. Phần dùng chung có cả ba owner. Cần ít nhất một người khác vai trò tác giả duyệt trước merge. Riêng S08 cần A và B duyệt cùng SHA. Xem [vai trò](docs/roles.md) và [quy trình](docs/contributing.md).

## Customer/Guest Booking Cancellation (C-10)

- `POST /api/v1/bookings/:id/cancel` dùng JWT ownership cho Customer hoặc D-06 OTP riêng cho Guest, áp dụng policy tối thiểu 120 phút.
- Refund dùng durable intent và key ổn định `refund:<paymentId>`; timeout/lost response giữ trạng thái chờ và chỉ hoàn tất sau khi Payment xác nhận.
- `/account/bookings` là lịch sử Customer; Guest hủy từ `/tickets/detail` bằng OTP mới sau khi xem vé.
- Customer cancellation và refund_pending/reload UI đã tích hợp qua #170/#161.
- D11 cancellation notification chỉ được gửi sau commit hoàn tất. Xem [C-10 technical notes](docs/c10-booking-cancellation.md) và [testing plan](docs/testing.md).

## Tài liệu

- [`docs/setup-day1-4.md`](docs/setup-day1-4.md): Checklist và thao tác từng ngày.
- [`docs/architecture.md`](docs/architecture.md): Cấu trúc API/Frontend/DB.
- [`docs/roles.md`](docs/roles.md): Phạm vi code từng người.
- [`docs/requirements.md`](docs/requirements.md): Yêu cầu và phạm vi Foundation.
- [`docs/decisions.md`](docs/decisions.md): Các quyết định còn cần chốt.
- [`docs/openapi.yaml`](docs/openapi.yaml): OpenAPI 3.1; generated manifest, runtime inventory và Redocly qua D13.
- [`docs/api-contract.md`](docs/api-contract.md): API contract bước đầu.
- [`docs/database.md`](docs/database.md): Schema khởi tạo và cách mở rộng.
- [`docs/design-system.md`](docs/design-system.md): Thống nhất theme/style.
- [`docs/contributing.md`](docs/contributing.md): Git/PR/CI.
- [`docs/deployment.md`](docs/deployment.md): Docker và môi trường.
- [`docs/testing.md`](docs/testing.md): Cách kiểm thử.
- [`docs/booking-payment-ui.md`](docs/booking-payment-ui.md): Kiến trúc UI C-07, luồng checkout và ảnh bàn giao.
- [`docs/evidence/B-12/README.md`](docs/evidence/B-12/README.md): Hồ sơ nghiệm thu bộ dữ liệu demo B-12 (`#168`), nguồn media và runbook nâng cấp staging.

## Bộ dữ liệu demo & tài khoản theo vai trò (B-12 / #168)

Khi chạy `docker compose up --build -d --wait` (hoặc `npm run db:seed:catalog` trên DB local đã migrate), allowlist `backend/db/catalog-seeds.cjs` tự động nạp bộ dữ liệu demo versioned (`2026.12-s08.2`) trên catalogue sạch, theo cách idempotent và không ghi đè dữ liệu nghiệp vụ hoặc xóa fixture gốc. B12/S08.1 đã có dữ liệu phải nâng cấp bằng quy trình riêng bên dưới:

- **Catalog công khai:** `24` phim chất lượng (`14` đang chiếu, `7` sắp chiếu, `3` đã ngừng chiếu — không tính `Phim demo` legacy), 24 poster thật đã kiểm tra cục bộ (500 × 750 px), không cần token TMDB khi chạy, trailer nhúng qua YouTube, [nguồn, ghi công và giới hạn sử dụng](docs/evidence/S-08/media.json), `4` cụm rạp hư cấu (`CineNova Sài Gòn Center`, `Thủ Đức Plaza`, `Hoàn Kiếm`, `Sông Hàn`), `8` phòng chiếu (`448` vị trí ghế có ghế đôi `couple_pair_id` hai chiều), `104` suất chiếu (`96` `on_sale` phủ 10 ngày tới từ `ngày mai` theo `Asia/Ho_Chi_Minh` để ổn định theo mọi khung giờ, `4` `draft`, `4` `completed`), `312` dòng giá VND, đủ tồn kho `showtime_seats`, và `8` combo active. Khi xem `/movies/:id` chọn tab từ `Ngày mai`, và khi xem tỷ lệ lấp đầy ghế tại `/admin/reports` đặt `Đến ngày` tới `hôm nay + 10 ngày`.
- **Nâng cấp từ B12 hoặc S08.1** · Xem [nghiệm thu S08.2](docs/evidence/S-08/acceptance.md) và [quy trình và giới hạn S08](docs/evidence/S-08/operations.md) trước khi thay đổi dữ liệu. Seed thông thường giữ nguyên bản ghi có sẵn.
- **Bổ sung lịch chiếu tương lai có kiểm soát** (không dịch chuyển lịch/booking cũ, từ chối `--from` quá khứ và suất `<= now`, yêu cầu `--apply --confirm`, đặt `B12_ALLOW_CONTROLLED_UPGRADE=1` hoặc `B12_ALLOW_SCHEDULE_REFRESH=1` nếu chạy ở `NODE_ENV=production`):
  ```bash
  cd backend
  node scripts/b12-refresh-schedule.mjs --from=2026-12-24 --days=14 --dry-run
  node scripts/b12-refresh-schedule.mjs --from=2026-12-24 --days=14 --apply --confirm
  ```
- **Cấp tài khoản demo theo vai trò (tách khỏi public catalog seed, KHÔNG commit mật khẩu/hash vào Git):**
  Chỉ chạy trong môi trường local/demo (`NODE_ENV !== 'production'`, `B12_DEMO_ACCOUNTS_ENABLE=1`), truyền mật khẩu mạnh (`>= 10` ký tự gồm chữ hoa, chữ thường, chữ số) từ biến môi trường hoặc file JSON ngoài Git (`B12_DEMO_ACCOUNT_PASSWORD_FILE`). Script tái sử dụng `createPasswordHasher` của A-16 (`bcrypt-hmac-sha384$v1$` + `scrypt`):
  - `admin@cinenova-demo.example.invalid` (`admin`)
  - `manager.sg@cinenova-demo.example.invalid` (`manager` — phạm vi `CineNova Sài Gòn Center` & `Thủ Đức Plaza`)
  - `manager.hn@cinenova-demo.example.invalid` (`manager` — phạm vi `CineNova Hoàn Kiếm`)
  - `staff.sg@cinenova-demo.example.invalid` (`staff` — phạm vi `CineNova Sài Gòn Center`)
  - `staff.hn@cinenova-demo.example.invalid` (`staff` — phạm vi `CineNova Hoàn Kiếm`)
  - `customer@cinenova-demo.example.invalid` (`customer`, đã xác thực email)
  ```bash
  # Trong Compose local demo (dùng runtime.env đã có AUTH_PASSWORD_PEPPER + dual/bcrypt):
  docker compose exec -T \
    -e B12_DEMO_ACCOUNTS_ENABLE=1 \
    -e B12_DEMO_ADMIN_PASSWORD="<out-of-git-password>" \
    -e B12_DEMO_MANAGER_SG_PASSWORD="<out-of-git-password>" \
    -e B12_DEMO_MANAGER_HN_PASSWORD="<out-of-git-password>" \
    -e B12_DEMO_STAFF_SG_PASSWORD="<out-of-git-password>" \
    -e B12_DEMO_STAFF_HN_PASSWORD="<out-of-git-password>" \
    -e B12_DEMO_CUSTOMER_PASSWORD="<out-of-git-password>" \
    backend node --env-file=/run/d13/runtime.env scripts/b12-provision-demo-accounts.mjs
  ```
  *Bàn giao tài khoản chấm điểm (mục 4.1):* mật khẩu demo được cấp riêng ngoài Git và gửi cho giảng viên qua kênh nộp bài/báo cáo nội bộ, tuyệt đối không commit vào repository, log hoặc ảnh chụp công khai.
- **Sinh dữ liệu giao dịch & báo cáo qua API thật** (môi trường demo cô lập, không ghi trực tiếp DB Payment/Notification; dùng `B12_DEMO_TX_RUN_TAG=<tag>` để gắn `Idempotency-Key` và định danh retry chính xác theo từng lần chạy):
  ```bash
  cd backend
  B12_DEMO_TRANSACTIONS_ENABLE=1 B12_DEMO_TX_RUN_TAG=demo-01 MAILPIT_BASE_URL=http://127.0.0.1:8025 npm run db:seed:demo-transactions
  ```
- **Nâng cấp DB staging 6 phim có kiểm soát:** xem runbook bàn giao cho Role D tại [`docs/evidence/B-12/staging-upgrade-runbook.md`](docs/evidence/B-12/staging-upgrade-runbook.md) (`--dry-run` mặc định, yêu cầu `--apply --confirm` và backup trước khi chạy).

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
From `backend/` after `npm ci`: `npm run openapi:check`, `npm run openapi:inventory`, `npm run openapi:generate`, `npm run openapi:lint`, `npm run openapi:lint:generated`, and `npm run test:coverage:report`. Coverage summary and LCOV are CI artifacts; the final 60% services/api mapping and threshold are not claimed by D13 alone. For an explicitly provisioned local demo database, `D13_DEMO_SEED=1` and an explicit `DATABASE_URL` enable `npm run db:seed:catalog` after migrations. This command refuses production, restricted runtime roles and non-local database hosts. Do not use it for production upgrades or QA fixtures. See [D13 technical compliance](docs/d13-technical-compliance.md). Root three-service bootstrap is described at the beginning of this README; its local/demo configuration does not certify cloud or release acceptance.
