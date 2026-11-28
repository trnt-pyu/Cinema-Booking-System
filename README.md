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

## D-09 — Security hardening

Core logging, request limits, CORS/error handling and internal-auth primitives: [security design](docs/d09-security.md). Test with `npm run test:d09` in `backend/`; replay verification uses PostgreSQL `cinema_test` and `npm run test:d09:integration`. See [verification evidence](docs/evidence/D-09/README.md). Local QA (28/11/2026): 11/11 command groups PASS. Real Payment/Notification endpoints and integrated cloud audit remain pending.
