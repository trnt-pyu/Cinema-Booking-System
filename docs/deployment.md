# Docker Compose – Development & Production Environment (S-02)

## 1. Mục Đích

Cấu hình Docker Compose giúp cả nhóm chạy và kiểm thử hệ thống Cinema Ticket Booking System trên cùng một môi trường tiêu chuẩn, gồm frontend SPA, Core Service, Payment Service và PostgreSQL 17.

Tài liệu này chuẩn hóa cấu hình cho mốc kiến trúc S-02, bảo đảm các kết nối liên dịch vụ, biến môi trường bảo mật, migrations, seeds và khả năng lưu trữ dữ liệu an toàn.

---

## 2. Cấu Trúc Dịch Vụ Môi Trường

| Service | Image/Công nghệ | Container Port | Host Port | Vai trò & Trách nhiệm chính |
|---|---|---|---|---|
| `db` | `postgres:17-alpine` | `5432` | `5433` | Cơ sở dữ liệu quan hệ PostgreSQL chung |
| `backend` | `node:22-alpine`, Express 5 | `3000` | `3000` | Core: Auth, Cinema, Movie, Showtime, Booking, Ticket |
| `payment-service` | `node:22-alpine`, Express 5 | `3001` | `3001` | Payment Simulator, idempotency và gọi xác nhận nội bộ Core (Role C) |
| `frontend` | `node:22-alpine`, React 19/Vite | `5173` | `5173` | Giao diện Single Page Application (Role A/B/C/D) |

### Đặc điểm kiến trúc mạng & lưu trữ:
- **Mạng Docker chung:** Các service giao tiếp qua DNS tên service (`db`, `backend`, `payment-service`).
- **Giao tiếp nội bộ (`/internal/v1/*`):** Bảo vệ bằng `X-Internal-Api-Key`, HMAC-SHA256 trên đúng raw request body, timestamp tối đa 300 giây, Event ID ổn định và replay receipt lưu PostgreSQL. Các secret riêng là `INTERNAL_API_KEY` và `INTERNAL_HMAC_SECRET` (tối thiểu 32 bytes).
- **Payment Simulator:** `PAYMENT_SIMULATOR_ENABLED` chỉ bật cho môi trường demo/phát triển; đặt `false` trong production. Guest checkout cần `BOOKING_ACCESS_TOKEN_SECRET` riêng, tối thiểu 32 bytes, dùng chung giữa Core và Payment.
- **Frontend Reverse Proxy:** Vite dev server chuyển tiếp request `/api/v1/payments/*` đến `payment-service:3001` và các API còn lại đến `backend:3000`.
- **Lưu trữ bền vững:** PostgreSQL sử dụng named volume `postgres_data` để dữ liệu không bị mất sau khi dừng container.
- **Node Modules Volumes:** Các container sử dụng named volume riêng (`backend_node_modules`, `payment_node_modules`, `frontend_node_modules`) tránh xung đột môi trường hệ điều hành host.

---

## 3. Cấu Hình Biến Môi Trường (.env)

Các biến môi trường chuẩn trong `.env` (tham khảo `.env.example`):

```bash
# Database Configuration
DATABASE_URL=postgres://cinema:cinema_local_only@db:5432/cinema_dev
POSTGRES_DB=cinema_dev
POSTGRES_USER=cinema
POSTGRES_PASSWORD=cinema_local_only
DB_PORT=5433

# Service Ports
BACKEND_PORT=3000
PAYMENT_PORT=3001
FRONTEND_PORT=5173

# Security & Inter-Service Secrets
AUTH_JWT_SECRET=<generated-long-random-secret-shared-with-core>
BOOKING_ACCESS_TOKEN_SECRET=<different-generated-secret-of-at-least-32-bytes>
INTERNAL_API_KEY=<generated-long-random-secret-shared-between-core-and-payment>
INTERNAL_HMAC_SECRET=<different-generated-secret-of-at-least-32-bytes>
PAYMENT_SIMULATOR_ENABLED=true # local/demo only; set false in production

# Internal Service Discovery URLs
CORE_SERVICE_URL=http://backend:3000
PAYMENT_SERVICE_URL=http://payment-service:3001

# Email & Notification Settings
SMTP_HOST=<smtp-host>
SMTP_PORT=587
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-app-password>
```

> **Lưu ý bảo mật:** File `.env` chứa mật khẩu và khóa bí mật đã được đưa vào `.gitignore`, tuyệt đối không commit lên GitHub.

---

## 4. Khởi Động & Kiểm Tra Hệ Thống

Tại thư mục gốc repository:

```powershell
# Kiểm tra cú pháp Compose
docker compose config --quiet

# Khởi chạy toàn bộ hệ thống ở chế độ nền
docker compose up --build -d

# Xem danh sách container đang chạy
docker compose ps
```

### Kiểm tra các điểm cuối dịch vụ:
- **Frontend:** `http://localhost:5173`
- **Core Service Health:** `http://localhost:3000/api/v1/health`
- **Core Service Database Readiness:** `http://localhost:3000/api/v1/ready`
- **Payment Service Health:** `http://localhost:3001/api/v1/health`

---

## 5. Migration và Dữ Liệu Seed

Cơ sở dữ liệu được khởi tạo và đồng bộ bằng Knex CLI:

```powershell
# Chạy toàn bộ migrations
docker compose exec -T backend npm run db:migrate

# Nạp dữ liệu danh mục mẫu
docker compose exec -T backend npm run db:seed
```

Dữ liệu seed mẫu bao gồm: Cụm rạp mẫu, phòng chiếu, ma trận ghế (`standard`, `vip`, `couple`), danh mục phim và các suất chiếu demo có bảng giá hoàn chỉnh.

---

## 6. Kiểm Tra Độ Bền Dữ Liệu (Persistence Test)

Quy trình xác minh dữ liệu không bị mất sau khi khởi động lại:

1. Chạy lệnh đếm bản ghi hiện có:
   ```powershell
   docker compose exec -T db psql -U cinema -d cinema_dev -c "SELECT COUNT(*) FROM movies;"
   ```
2. Dừng toàn bộ containers:
   ```powershell
   docker compose down
   ```
   *(Không dùng tham số `-v` vì sẽ xóa named volume)*.
3. Khởi động lại:
   ```powershell
   docker compose up -d
   ```
4. Truy vấn lại để đối chiếu số lượng bản ghi. Dữ liệu phải được giữ nguyên vẹn.

---

## 7. Bằng Chứng Nghiệm Thu (Evidence Collection)

Tất cả log kiểm tra, trạng thái container và kết quả chạy Compose được lưu tự động trong workflow CI tại `.github/workflows/compose.yml` và artifact `docs/evidence/D-02/`.
