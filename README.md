# Cinema Booking System

Đồ án môn Phát triển ứng dụng web · HCMUS

Hệ thống đặt vé rạp phim trực tuyến dành cho khách vãng lai, khách hàng có tài khoản và nhân viên vận hành. Hệ thống hỗ trợ quản lý danh mục, chọn ghế, đặt vé, thanh toán giả lập, phát hành vé QR, tra cứu/hủy vé, check-in và báo cáo vận hành.

## Trải nghiệm hệ thống

| Môi trường | Phạm vi | Địa chỉ |
| --- | --- | --- |
| Cloud Preview (Render; Vercel SPA sau khi nghiệm thu) | Danh mục công khai, thông tin suất chiếu, API đọc và Swagger UI; không nghiệm thu giao dịch ghi | [Website](https://cinema-booking-staging.onrender.com/) · [Swagger UI](https://cinema-booking-staging.onrender.com/docs/) |
| Docker local (khuyến nghị để demo) | Ba dịch vụ độc lập, dữ liệu demo, 5 luồng nghiệp vụ, email sandbox | http://localhost:56173 (sau khi chạy hướng dẫn dưới đây) |

**Phạm vi bàn giao:** Cloud Preview miễn phí cùng revision release với Docker sau triển khai; dùng Docker local để trình diễn tích hợp. Payment là mô phỏng, không xử lý tiền thật. Email trên local được nhận qua Mailpit, không gửi email thật. Chưa có nghiệm thu cloud tích hợp 3 service, cloud Auth/Booking/Payment/Notification hoặc SMTP trên cloud. Không gọi Preview là production release.

## Kiến trúc

```mermaid
flowchart LR
  U[Trình duyệt] --> F[React SPA]
  F --> C[Core REST API]
  F --> P[Payment REST API]
  P <-->|Service authentication| C
  C --> N[Notification REST API]
  C --> B[(PostgreSQL nghiệp vụ)]
  P --> B
  N --> D[(PostgreSQL notification)]
  N --> M[Mailpit - local]
```

Sơ đồ mô tả stack Docker tích hợp, không phải topology Preview. Core xử lý Auth/RBAC, danh mục, suất chiếu, ghế, booking và vé; Payment quản lý thanh toán/refund giả lập; Notification xử lý gửi email. Core và Payment dùng cùng database nghiệp vụ với runtime role riêng; Notification dùng database riêng. Frontend không nhận thông tin đăng nhập DB. Xem [kiến trúc](docs/architecture.md), [database](docs/database.md) và [service authentication](docs/d12-service-auth.md).

## Chạy demo đầy đủ (Windows / macOS / Linux)

**Cần:** Git, Node.js 22.22.0 trở lên, Docker Desktop hoặc Docker Engine cục bộ với Linux containers và Compose 2.24.4 trở lên.

Tại thư mục gốc repository:

```bash
node deploy/demo/recording.mjs start
```

Lệnh này sử dụng Compose project riêng `cinema-d10-recording`, khởi tạo DB/keys, danh mục mẫu và 6 tài khoản demo theo vai trò, xác minh readiness. Không cần tự tạo `.env`, không dùng bí mật cloud.

| Địa chỉ local | Nội dung |
| --- | --- |
| http://localhost:56173 | Website |
| http://localhost:56825 | Mailpit (OTP, reset password, QR demo) |
| http://localhost:56000/api/v1/ready | Core readiness |
| http://localhost:56001/api/v1/ready | Payment readiness |

Tài khoản/mật khẩu được tạo riêng ngoài Git tại `~/.cinema-d10-recording/accounts.json`. Không ghi hình hoặc công khai mật khẩu. Danh sách email đăng nhập, hướng dẫn quay video, khôi phục lỗi và kiểm tra Notification nội bộ: [hướng dẫn demo](deploy/demo/README.md).

```bash
node deploy/demo/recording.mjs status
node deploy/demo/recording.mjs stop
```

Lệnh stop giữ dữ liệu và keys. Không dùng `down -v` nếu không chủ động reset đúng project.

### Chạy stack phát triển thông thường

Nếu không dùng project riêng để quay video:

```bash
docker compose up --build -d --wait
```

Website: http://localhost:5173; Mailpit: http://localhost:8025. Core: http://localhost:3000; Payment: http://localhost:3001. Hai database, Notification REST và SMTP không publish host port. Các cổng có thể đổi bằng `FRONTEND_PORT`, `BACKEND_PORT`, `PAYMENT_PORT`, `D11_MAILPIT_PORT`. Chi tiết cấu hình, legacy/native và bảo trì: [deployment guide](docs/deployment.md), [S08 operations](docs/evidence/S-08/operations.md).

## 5 luồng nghiệp vụ chính

1. Admin thiết lập rạp, phòng, ghế, phim, giá, combo và suất chiếu.
2. Customer đăng ký, xác thực email, đăng nhập và quản lý tài khoản.
3. Customer chọn suất, giữ ghế, đặt vé, thanh toán giả lập và nhận vé QR.
4. Guest đặt vé không cần đăng nhập, nhận vé và tra cứu bằng OTP.
5. Manager quản lý suất chiếu; Staff check-in đúng phạm vi; Manager xem kết quả vận hành.

Kiểm chứng riêng hủy vé Customer/Guest, refund, giải phóng ghế và thông báo. Danh mục demo dùng rạp hư cấu và lịch mô phỏng; xem [dữ liệu S08](docs/evidence/S-08/README.md), [nguồn media](docs/evidence/S-08/media.json) và [tài khoản B12](docs/evidence/B-12/README.md).

## Cấu trúc repository

| Thư mục / file | Vai trò |
| --- | --- |
| `frontend/` | React SPA, giao diện khách hàng và quản trị |
| `backend/` | Express APIs, migrations, seeds, tests |
| `shared/` | Thành phần chia sẻ giữa các service |
| `deploy/` | Cấu hình Preview và bộ chạy demo |
| `e2e/` | Playwright end-to-end tests |
| `docs/` | Yêu cầu, kiến trúc, API, kiểm thử, evidence |
| `.github/workflows/` | CI/CD và các bài kiểm tra chuyên biệt |
| `docker-compose*.yml` | Cấu hình Docker theo từng môi trường; [bảng phân loại](deploy/demo/README.md#cấu-hình-yaml) |
| `redocly.yaml` | Quy tắc kiểm tra OpenAPI |

Không cần chạy từng file Compose. Lệnh demo chọn đúng overlays; lệnh Compose mặc định tự nạp `docker-compose.yml` + `docker-compose.override.yml`. Các file QA riêng được giữ để tái lập kết quả kiểm thử.

## Kiểm thử và tài liệu

```bash
cd backend
npm ci
npm run lint
npm run test:ci
cd ../frontend
npm ci
npm run lint
npm run test:ci
npm run build
```

Một số bộ integration test cần PostgreSQL test được cấu hình trước; không dùng DB demo hoặc Preview. Xem [hướng dẫn kiểm thử](docs/testing.md), [D10 integration QA](docs/d10-qa-infrastructure.md) và [evidence D10](docs/evidence/D-10/README.md). Kết quả CI chỉ áp dụng cho SHA được kiểm tra, không phải chứng nhận cloud.

- [Yêu cầu đồ án](docs/requirements.md) · [OpenAPI](docs/openapi.yaml) · [API contract](docs/api-contract.md)
- [Bảo mật D09](docs/d09-security.md) · [D11/D12 integration](docs/d11-d12-independent-acceptance.md) · [D13 compliance](docs/d13-requirements-traceability.md)
- [Quy trình đóng góp](docs/contributing.md) · [Phân công nhóm](docs/roles.md) · [CODEOWNERS](.github/CODEOWNERS)

<!-- D08-STAGING-BEGIN -->
## Cloud Preview (D08 / D10 demo)

Render: [Website](https://cinema-booking-staging.onrender.com/) · [Health](https://cinema-booking-staging.onrender.com/api/v1/health) · [Readiness](https://cinema-booking-staging.onrender.com/api/v1/ready) · [Swagger UI](https://cinema-booking-staging.onrender.com/docs/).

Đây là bản Preview đọc riêng, không phải bản Docker tích hợp. [D08 evidence](docs/evidence/D-08/README.md) lưu kết quả theo từng revision. Quyết định giữ ngân sách 0 USD: không tạo thêm service/DB trả phí, chỉ nâng cấp Preview từ SHA release đã kiểm thử; Vercel Hobby phục vụ cùng SPA, Render tiếp tục chặn API ghi. URL Vercel sẽ được bổ sung sau smoke thực tế. Các tiêu chí cloud tích hợp chưa được nghiệm thu được ghi trong [runbook](deploy/demo/README.md).
<!-- D08-STAGING-END -->
