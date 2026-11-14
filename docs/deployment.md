# Docker Compose – Development Environment

## 1. Mục đích

Cấu hình Docker Compose giúp cả nhóm chạy và kiểm thử Cinema Booking System trên cùng một môi trường, gồm frontend, backend và PostgreSQL.

Phần này thuộc D-02, tập trung kiểm tra môi trường phát triển, kết nối giữa các dịch vụ, migrations, seed và khả năng lưu dữ liệu.

## 2. Cấu trúc dịch vụ

| Service  | Image/Công nghệ            | Container port | Host port |
| -------- | -------------------------- | -------------- | --------- |
| db       | postgres:17-alpine         | 5432           | 5433      |
| backend  | node:22-alpine, Express    | 3000           | 3000      |
| frontend | node:22-alpine, React/Vite | 5173           | 5173      |

- Frontend gửi các yêu cầu `/api` tới backend thông qua Vite proxy.
- Backend kết nối PostgreSQL bằng hostname `db` trong mạng Docker.
- PostgreSQL sử dụng named volume `postgres_data`.
- Backend và frontend sử dụng named volumes riêng cho `node_modules`.
- Các cổng phát triển được giới hạn trên `127.0.0.1`.

## 3. Cấu hình môi trường

Các file chính:

- `docker-compose.yml`
- `.env.example`
- `backend/Dockerfile`
- `frontend/Dockerfile`
- `backend/.dockerignore`
- `frontend/.dockerignore`
- `backend/knexfile.cjs`

Compose đọc các biến cấu hình PostgreSQL, backend port, frontend port và database port. Mật khẩu trong `.env.example` chỉ dành cho demo local.

Không đưa secrets thật vào Git.

## 4. Khởi động hệ thống

Tại thư mục gốc repository:

```powershell
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

Xem logs:

```powershell
docker compose logs --tail=100
```

Kiểm tra:

- Frontend: http://localhost:5173
- UI Showcase: http://localhost:5173/ui-showcase
- SeatMap demo: http://localhost:5173/booking/demo
- Health API: http://localhost:3000/api/v1/health
- Readiness API: http://localhost:3000/api/v1/ready

## 5. Migration và seed

Backend thực hiện lần lượt:

```text
npm run db:migrate
npm run db:seed
npm run dev
```

Các migration thuộc bốn nhóm:

- Auth/Cinema
- Movie/Showtime
- Booking/Payment
- Ticket/Check-in

File `00_demo_catalog.cjs` nạp dữ liệu rạp, phòng, phim, suất chiếu và ghế mẫu. Dữ liệu seed có ID cố định và sử dụng `onConflict('id').ignore()` để hạn chế tạo trùng khi chạy lại.

Lệnh kiểm tra migration:

```powershell
docker compose exec -T backend npm run db:migrate
```

Lệnh kiểm tra seed:

```powershell
docker compose exec -T backend npm run db:seed
```

Kết quả phải được xác nhận bằng việc truy vấn dữ liệu trước và sau khi chạy lại.

## 6. Kiểm tra kết nối

Backend có hai endpoint:

- `/api/v1/health`: xác nhận tiến trình backend đang phản hồi.
- `/api/v1/ready`: truy vấn PostgreSQL để xác nhận backend kết nối được database.

Khi hoạt động bình thường, cả hai trả HTTP 200. Nếu database không khả dụng, readiness được thiết kế để trả HTTP 503.

Frontend proxy được kiểm tra tại:

```text
http://localhost:5173/api/v1/health
```

API nghiệp vụ `/api/v1/movies` ở Foundation hiện trả HTTP 501 do chưa triển khai.

## 7. Kiểm tra dữ liệu sau restart

Để kiểm tra named volume PostgreSQL:

1. Tạo một bản ghi thử có ID cố định.
2. Xác nhận bản ghi tồn tại.
3. Chạy `docker compose down`.
4. Chạy `docker compose up -d`.
5. Truy vấn lại bản ghi.
6. Lưu kết quả và xóa bản ghi thử.

Lệnh `docker compose down` không kèm `-v` giữ lại named volumes. Không dùng `down -v` nếu cần giữ dữ liệu database.

## 8. GitHub Actions

Workflow hiện có `.github/workflows/ci.yml` phục vụ frontend/backend lint, tests và build.

D-02 bổ sung workflow `.github/workflows/compose.yml` để kiểm tra:

- Docker Compose config.
- Build và khởi động các dịch vụ.
- Frontend, backend health/readiness.
- Migration và seed.
- Không tạo trùng dữ liệu seed khi chạy lại.

Kết quả được lấy từ GitHub Actions run thực tế và liên kết vào Issue D-02.

## 9. Trạng thái nghiệm thu

| Kiểm tra                         | Kết quả  | Bằng chứng         |
| -------------------------------- | -------- | ------------------ |
| Compose config                   | ghi nhận | Terminal/config    |
| Image build                      | ghi nhận | Build log          |
| Ba services hoạt động            | ghi nhận | Compose ps         |
| Backend kết nối PostgreSQL       | ghi nhận | Readiness API      |
| Migration thành công             | ghi nhận | Knex/migrations    |
| Seed không trùng                 | ghi nhận | Database count     |
| Frontend gọi được backend        | ghi nhận | Vite proxy API     |
| Database giữ dữ liệu qua restart | ghi nhận | Persistence test   |
| GitHub Actions Compose           | ghi nhận | Workflow URL       |
| Log và ảnh nghiệm thu            | ghi nhận | docs/evidence/D-02 |

## 10. Giới hạn

Môi trường hiện tại dành cho phát triển và kiểm thử Foundation. Chưa bao gồm HTTPS, production secrets, backup/restore đầy đủ, cloud deployment hoặc cơ chế tự động triển khai production.

Những yêu cầu này sẽ được xử lý trong các Issues triển khai và bảo mật tiếp theo.
