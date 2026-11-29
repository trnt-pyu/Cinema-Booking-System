# Cinema Booking System – Foundation D1–D4

HCMUS · Web Application Development · React SPA + Express REST API + PostgreSQL.

> **Trạng thái:** chỉ là nền tảng ngày 1–4. Chưa có xác thực, giữ ghế, thanh toán, phát hành vé hoặc check-in thật. Các route nghiệp vụ backend trả `501 NOT_IMPLEMENTED` có chủ đích. Giao diện dữ liệu mẫu không kết nối database. Không triển khai bản này như sản phẩm thật.

## Yêu cầu môi trường

- Node.js **22.22.0 trở lên** (để dùng React Router 8).
- npm đi kèm Node.js, Git, Docker Desktop + Docker Compose V2.
- Cổng trống: `5173` (Frontend), `3000` (Backend), `5433` (PostgreSQL trên máy host).

## Chạy toàn bộ bằng Docker (khuyến nghị)

```bash
docker compose up --build
```

Đợi các service khởi động, sau đó truy cập:

| Địa chỉ | Ý nghĩa |
|---|---|
| http://localhost:5173 | React SPA dùng dữ liệu minh họa |
| http://localhost:5173/ui-showcase | Demo theme và UI elements |
| http://localhost:3000/api/v1/health | Kiểm tra Express đang chạy |
| http://localhost:3000/api/v1/ready | Kiểm tra kết nối PostgreSQL |
| http://localhost:3000/api/v1/movies | API chưa viết – trả 501 |

Kiểm tra bằng PowerShell:

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/ready
```

Dừng: `docker compose down`. Không dùng `docker compose down -v` nếu muốn giữ dữ liệu PostgreSQL.

## Chạy ứng dụng bằng Node.js (nếu đã có PostgreSQL)

```bash
cd backend
npm install
cp .env.example .env  # Trên Windows PowerShell: Copy-Item .env.example .env
npm run db:migrate
npm run db:seed
npm run dev
```

Trong terminal khác:

```bash
cd frontend
npm install
npm run dev
```

Nếu chạy backend ngoài Docker, `DATABASE_URL` trong `backend/.env` phải trỏ đến `localhost:5433` (PostgreSQL khởi tạo bằng Compose với `docker compose up db -d`). Frontend Vite proxy mặc định gọi `http://localhost:3000`.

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

> D-08 deploys the current React SPA and Core Express API, not a final production release. Where this README describes Foundation D1–D4, that is historical: the current main includes Auth, Cinema, Movie/Showtime and Ticket lookup implementations. Consult Issues/PRs for the current module status. Booking/Payment, separate services and cross-role E2E must be integrated before final demo.

The initial preview URLs were reported in PR #97 (deployed source `a7990c4`); the review fix does not itself redeploy cloud:

- Frontend: https://cinema-booking-staging.onrender.com/
- API health: https://cinema-booking-staging.onrender.com/api/v1/health
- Database readiness: https://cinema-booking-staging.onrender.com/api/v1/ready
- Swagger UI: https://cinema-booking-staging.onrender.com/docs/

Development uses the existing `docker-compose.yml`. Production-image rehearsal uses `docker-compose.staging.yml` and `deploy/staging/Dockerfile` (same-origin React + Core API). From the repository root:

```powershell
# Stage D-08 source before running the reproducible local QA.
node deploy/staging/local-qa.mjs "$env:TEMP/d08-local-smoke.txt"
```

The runner builds the production image in a disposable Compose project, validates PostgreSQL migration/seed safety and representative writes, transactions and constraints, runs 16 HTTP checks at each of three phases, and verifies complete tracked row snapshots after web and database container recreation. It cleans up only the disposable project. Use a fresh report path on subsequent runs.

Existing `.env.staging` is not used by the disposable QA runner; preserve it for manual local rehearsal. Initial public staging is preview-only (read-only catalog + health/readiness), not full Auth/Booking/Payment/QR E2E. See [Deployment guide](docs/deployment.md) and [D-08 evidence](docs/evidence/D-08/README.md). Never commit environment secrets.
<!-- D08-STAGING-END -->


## Module ownership

| Role | Chịu trách nhiệm |
|---|---|
| A | `backend/src/modules/auth`, `cinema` và `frontend/src/features/auth`, `cinema`; Design System |
| B | `backend/src/modules/movie`, `showtime` và `frontend/src/features/movies`; hai Layout |
| C | `backend/src/modules/booking` và `frontend/src/features/booking`; SeatMap preview |
| D | `backend/src/modules/ticket`, `docker-compose.yml`, Dockerfile, `.github/workflows`, môi trường |

Chỉ có Role D infrastructure + ticket contract ở Foundation; API thật được phát triển ở những giai đoạn sau.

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

## Không nằm trong Foundation

`Login/Register` thật; CRUD phim/rạp; auth/RBAC; ghế realtime; transaction giữ ghế; thanh toán; QR và check-in thật; gửi mail; triển khai cloud; coverage 60%; test E2E đầy đủ. Đây là các Issues trong các giai đoạn tiếp theo.
