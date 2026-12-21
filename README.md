
# CineNova — Cinema Booking System

> Đồ án cuối kỳ môn Phát triển ứng dụng Web — Trường Đại học Khoa học Tự nhiên, ĐHQG-HCM (HCMUS).

![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-REST_API-000000?logo=express)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-Frontend-000000?logo=vercel)
![Render](https://img.shields.io/badge/Render-Backend-46E3B7?logo=render&logoColor=white)

CineNova là hệ thống đặt vé xem phim trực tuyến dành cho khách vãng lai, khách hàng có tài khoản và nhân viên vận hành rạp chiếu phim.

Dự án cung cấp các chức năng từ quản lý danh mục phim, rạp, phòng chiếu và suất chiếu đến lựa chọn ghế, đặt vé, thanh toán giả lập, phát hành vé QR, tra cứu vé, hủy vé, check-in và thống kê vận hành.

## 1. Trải nghiệm hệ thống

| Tài nguyên | Đường dẫn |
| --- | --- |
| Website chính — Vercel | [cinenova-cinema-booking.vercel.app](https://cinenova-cinema-booking.vercel.app/) |
| Website dự phòng — Render | [cinema-booking-staging.onrender.com](https://cinema-booking-staging.onrender.com/) |
| Tài liệu API — Swagger UI | [API Documentation](https://cinema-booking-staging.onrender.com/docs/) |
| API Health | [Health Check](https://cinenova-cinema-booking.vercel.app/api/v1/health) |
| API Readiness | [Readiness Check](https://cinenova-cinema-booking.vercel.app/api/v1/ready) |
| Docker local | [http://localhost:56173](http://localhost:56173) |

### Phạm vi triển khai

| Môi trường | Phạm vi chức năng |
| --- | --- |
| **Cloud Preview** | Xem danh mục phim, cụm rạp, chi tiết phim, suất chiếu, sơ đồ ghế và tính giá vé tham khảo. |
| **Docker local** | Chạy hệ thống tích hợp với Core, Payment, Notification, PostgreSQL và Mailpit; hỗ trợ trình diễn đầy đủ các luồng nghiệp vụ. |

Cloud Preview sử dụng chế độ chỉ đọc nhằm đảm bảo an toàn cho môi trường triển khai công khai. Các chức năng đăng ký, xác thực tài khoản, đặt vé, giữ ghế, thanh toán, phát hành vé và quản trị được trình diễn trên Docker local.

Thanh toán trong dự án là thanh toán giả lập, không thực hiện giao dịch tài chính thật. Email trên môi trường local được xử lý bằng Mailpit sandbox.

## 2. Chức năng chính

| Đối tượng | Chức năng |
| --- | --- |
| Guest | Xem phim, tìm kiếm rạp và suất chiếu, đặt vé không cần tài khoản, tra cứu và hủy vé thông qua cơ chế xác minh phù hợp. |
| Customer | Đăng ký, xác thực email, đăng nhập, quản lý hồ sơ, đặt vé, thanh toán giả lập, nhận vé QR, xem lịch sử và hủy vé. |
| Admin | Quản lý danh mục phim, rạp, phòng chiếu, ghế, giá vé, combo và thiết lập hệ thống. |
| Manager | Quản lý suất chiếu, theo dõi tình trạng vận hành, doanh thu, số lượng vé và tỷ lệ lấp đầy trong phạm vi được phân quyền. |
| Staff | Tra cứu thông tin vé và thực hiện check-in trong phạm vi rạp được phân quyền. |

### Các luồng nghiệp vụ tích hợp

1. Admin thiết lập dữ liệu và cấu hình hệ thống rạp chiếu phim.
2. Customer đăng ký, xác thực email, đăng nhập và quản lý tài khoản.
3. Customer chọn suất chiếu, giữ ghế, đặt vé, thanh toán giả lập và nhận vé QR.
4. Guest đặt vé không cần đăng nhập và tra cứu vé bằng OTP.
5. Manager quản lý suất chiếu, Staff thực hiện check-in và Manager theo dõi kết quả vận hành.

Hệ thống đồng thời hỗ trợ các luồng bổ sung như hủy vé, hoàn tiền giả lập, giải phóng ghế, khôi phục mật khẩu và gửi thông báo.

## 3. Công nghệ sử dụng

| Thành phần | Công nghệ |
| --- | --- |
| Frontend | React, Vite, React Router |
| Backend | Node.js, Express, REST API |
| Database | PostgreSQL 17 |
| Authentication | JWT, OTP, Role-Based Access Control (RBAC) |
| Payment | Payment Service, Payment Simulator |
| Notification | Notification Service, SMTP, Mailpit |
| API Documentation | OpenAPI, Swagger UI, Redocly |
| Testing | Vitest, Playwright |
| Containerization | Docker, Docker Compose |
| CI/CD | GitHub Actions |
| Cloud Hosting | Vercel, Render |

## 4. Kiến trúc hệ thống

### 4.1. Kiến trúc tích hợp — Docker local

```mermaid
flowchart TD
    U["Guest / Customer / Admin / Manager / Staff"]

    U --> F["React SPA"]

    F --> C["Core REST API"]
    F --> P["Payment REST API"]

    C <-->|Service Authentication| P
    C -->|Service Authentication| N["Notification REST API"]

    C --> B[("PostgreSQL - Business Database")]
    P --> B

    N --> D[("PostgreSQL - Notification Database")]
    N --> M["Mailpit - SMTP Sandbox"]
```

| Thành phần | Trách nhiệm |
| --- | --- |
| Core Service | Xác thực, phân quyền, quản lý danh mục, suất chiếu, ghế, đặt vé và vé. |
| Payment Service | Xử lý thanh toán, trạng thái giao dịch và hoàn tiền giả lập. |
| Notification Service | Xử lý thông báo email, OTP và vé điện tử trong các luồng tích hợp. |
| Business Database | Lưu trữ dữ liệu nghiệp vụ của Core và Payment; sử dụng runtime role riêng cho từng service. |
| Notification Database | Lưu trữ dữ liệu Notification độc lập với database nghiệp vụ. |

Các dịch vụ sử dụng cơ chế xác thực nội bộ và phân quyền database phù hợp với trách nhiệm của từng thành phần. Frontend không truy cập trực tiếp database hoặc nhận thông tin xác thực database.

### 4.2. Kiến trúc triển khai thực tế — Cloud Preview

```mermaid
flowchart LR
    U["Web Browser"]
    V["Vercel - React SPA"]
    R["Render - Core API Preview"]
    D[("Render PostgreSQL")]

    U -->|HTTPS| V
    V -->|HTTPS API Proxy| R
    R -->|Database Connection| D
```

Frontend được triển khai trên Vercel Hobby. Các yêu cầu API được chuyển tiếp qua HTTPS đến Render Free, sử dụng PostgreSQL hiện có.

Cloud Preview chỉ cung cấp các chức năng công khai được cho phép. Payment Service và Notification Service chưa được triển khai độc lập trên cloud.

Chi tiết thiết kế:

- [System Architecture](docs/architecture.md)
- [Database Design](docs/database.md)
- [Service Authentication](docs/d12-service-auth.md)
- [Deployment Guide](docs/deployment.md)

## 5. Cài đặt và chạy hệ thống

### 5.1. Yêu cầu môi trường

- Git.
- Node.js từ phiên bản `22.22.0` trở lên.
- Docker Desktop hoặc Docker Engine với Linux containers.
- Docker Compose từ phiên bản `2.24.4` trở lên.

### 5.2. Clone repository

```bash
git clone https://github.com/trnt-pyu/Cinema-Booking-System.git
cd Cinema-Booking-System
```

Để tái lập chính xác phiên bản đã triển khai cloud:

```bash
git checkout --detach 1af7d19d605b1932a2a94540de73d851c7695c59
```

### 5.3. Chạy hệ thống demo đầy đủ

Khởi động Docker, sau đó thực hiện tại thư mục gốc repository:

```bash
node deploy/demo/recording.mjs start
```

Script sử dụng Docker Compose project riêng `cinema-d10-recording`, thực hiện khởi tạo database, khóa xác thực, dữ liệu mẫu, tài khoản demo và kiểm tra trạng thái sẵn sàng của các dịch vụ.

Không cần tự tạo file `.env` hoặc sử dụng thông tin xác thực từ môi trường cloud.

### 5.4. Địa chỉ truy cập local

| Thành phần | Địa chỉ |
| --- | --- |
| Frontend | http://localhost:56173 |
| Core API Readiness | http://localhost:56000/api/v1/ready |
| Payment API Readiness | http://localhost:56001/api/v1/ready |
| Mailpit Web UI | http://localhost:56825 |

PostgreSQL, Notification REST API và SMTP không được publish ra host trong cấu hình demo mặc định.

### 5.5. Tài khoản demo

Hệ thống tạo các tài khoản demo theo vai trò Admin, Manager, Staff và Customer.

| Vai trò | Email |
| --- | --- |
| Admin | `admin@cinenova-demo.example.invalid` |
| Manager — Sài Gòn | `manager.sg@cinenova-demo.example.invalid` |
| Manager — Hà Nội | `manager.hn@cinenova-demo.example.invalid` |
| Staff — Sài Gòn | `staff.sg@cinenova-demo.example.invalid` |
| Staff — Hà Nội | `staff.hn@cinenova-demo.example.invalid` |
| Customer | `customer@cinenova-demo.example.invalid` |

Mật khẩu được tạo riêng trên máy chạy demo và lưu ngoài repository tại:

```text
~/.cinema-d10-recording/accounts.json
```

Không commit, công khai hoặc ghi hình nội dung file chứa mật khẩu.

Chi tiết tài khoản và phạm vi phân quyền: [Demo Runbook](deploy/demo/README.md).

### 5.6. Kiểm tra và dừng hệ thống

Kiểm tra trạng thái:

```bash
node deploy/demo/recording.mjs status
```

Dừng hệ thống:

```bash
node deploy/demo/recording.mjs stop
```

Lệnh dừng giữ nguyên database, dữ liệu và khóa đã tạo. Không sử dụng `docker compose down -v` nếu không chủ động đặt lại dữ liệu của đúng môi trường.

### 5.7. Chạy môi trường phát triển thông thường

Ngoài cấu hình dành riêng cho demo, có thể chạy môi trường phát triển mặc định:

```bash
docker compose up --build -d --wait
```

| Thành phần | Địa chỉ mặc định |
| --- | --- |
| Frontend | http://localhost:5173 |
| Core API | http://localhost:3000 |
| Payment API | http://localhost:3001 |
| Mailpit | http://localhost:8025 |

Docker Compose tự động kết hợp `docker-compose.yml` và `docker-compose.override.yml` khi không chỉ định tùy chọn `-f`.

Không cần chạy đồng thời tất cả các file Docker Compose trong repository.

## 6. Cấu trúc repository

```text
Cinema-Booking-System/
├── .github/
│   └── workflows/                  # GitHub Actions
├── backend/                        # Core, Payment, Notification APIs
├── deploy/                         # Deployment và demo configuration
├── docs/                           # Thiết kế, API, bảo mật và evidence
├── e2e/                            # End-to-end testing
├── frontend/                       # React SPA
├── scripts/                        # Scripts hỗ trợ dự án
├── shared/                         # Thành phần dùng chung
├── docker-compose.yml              # Compose nền tảng
├── docker-compose.override.yml     # Local demo mặc định
├── docker-compose.staging.yml      # Cloud Preview rehearsal
├── docker-compose.e2e.yml          # E2E QA độc lập
├── docker-compose.e2e-integrated.yml
├── docker-compose.d06.mailpit.yml
├── docker-compose.notification.yml
├── docker-compose.restricted.yml
├── redocly.yaml                    # OpenAPI validation
└── README.md
```

### Phân loại cấu hình Docker và QA

| File | Mục đích |
| --- | --- |
| `docker-compose.yml` | Cấu hình nền tảng của hệ thống. |
| `docker-compose.override.yml` | Bổ sung cấu hình local tích hợp, khởi tạo secrets, database và Mailpit. |
| `docker-compose.staging.yml` | Kiểm thử image Cloud Preview trong môi trường cô lập. |
| `docker-compose.e2e.yml` | Môi trường End-to-End QA độc lập. |
| `docker-compose.e2e-integrated.yml` | Overlay phục vụ kiểm thử tích hợp trên stack local. |
| `docker-compose.d06.mailpit.yml` | SMTP sandbox phục vụ kiểm thử nghiệp vụ D06. |
| `docker-compose.notification.yml` | Sandbox kiểm thử Notification Service. |
| `docker-compose.restricted.yml` | Kiểm chứng quyền truy cập database hạn chế theo từng service. |
| `deploy/demo/compose.recording.yml` | Overlay cho môi trường demo riêng. |
| `redocly.yaml` | Cấu hình kiểm tra hợp đồng OpenAPI. |

Các cấu hình được duy trì riêng để cô lập môi trường phát triển, demo, kiểm thử tích hợp, kiểm thử bảo mật và rehearsal triển khai.

## 7. Kiểm thử và đảm bảo chất lượng

### Backend

```bash
cd backend
npm ci
npm run lint
npm run test:ci
```

### Frontend

```bash
cd frontend
npm ci
npm run lint
npm run test:ci
npm run build
```

Thực hiện các nhóm lệnh từ thư mục gốc repository. Một số bộ integration test yêu cầu database kiểm thử được cấu hình trước.

### End-to-End Testing

Playwright được sử dụng để kiểm chứng các luồng nghiệp vụ tích hợp trong môi trường QA riêng.

Các nhóm kiểm thử bao gồm:

- Authentication và Role-Based Access Control.
- Catalog, cinema, showtime và seat management.
- Booking, payment simulation và ticket issuance.
- Guest ticket lookup, cancellation và refund.
- Notification, check-in và operational reporting.
- Service authentication và database permission.
- Cloud Preview, API contract và deployment readiness.

Không sử dụng database demo hoặc database cloud để chạy các bộ kiểm thử có khả năng thay đổi dữ liệu.

Chi tiết:

- [GitHub Actions](https://github.com/trnt-pyu/Cinema-Booking-System/actions)
- [Testing Guide](docs/testing.md)
- [D10 QA Infrastructure](docs/d10-qa-infrastructure.md)
- [D10 Test Evidence](docs/evidence/D-10/README.md)

## 8. Bảo mật hệ thống

Các cơ chế bảo mật được xây dựng trong dự án bao gồm:

- Xác thực người dùng bằng JWT và xác minh OTP.
- Phân quyền theo vai trò và phạm vi nghiệp vụ.
- Xác thực các yêu cầu liên dịch vụ.
- Kiểm tra và xác thực dữ liệu đầu vào.
- Phân tách runtime role và quyền truy cập database.
- Cô lập database và Notification Service trong môi trường Docker tích hợp.
- Quản lý secrets ngoài source code.
- HTTPS và giới hạn các API được phép truy cập trên Cloud Preview.

Chi tiết thiết kế và kết quả kiểm chứng:

- [Security — D09](docs/d09-security.md)
- [Service Integration — D11/D12](docs/d11-d12-independent-acceptance.md)
- [Requirements Traceability — D13](docs/d13-requirements-traceability.md)

<!-- D08-STAGING-BEGIN -->
## 9. Triển khai Cloud Preview

### Thông tin bản triển khai

| Thuộc tính | Giá trị |
| --- | --- |
| Branch nguồn | `main` |
| Commit đã triển khai | [`1af7d19`](https://github.com/trnt-pyu/Cinema-Booking-System/commit/1af7d19d605b1932a2a94540de73d851c7695c59) |
| Frontend Hosting | Vercel Hobby |
| Backend Hosting | Render Free |
| Database | Render PostgreSQL 17 Free |
| Deployment Mode | Cloud Preview — Read-only |
| Pull Request triển khai | [PR #186](https://github.com/trnt-pyu/Cinema-Booking-System/pull/186) |

Vercel và Render được triển khai từ cùng commit nguồn. Phiên bản đã được kiểm tra CI trước khi triển khai.

### Kết quả kiểm chứng cloud

| Hạng mục | Kết quả |
| --- | --- |
| Vercel deployment | Thành công |
| Render deployment | Thành công |
| PostgreSQL connectivity | Đã xác minh |
| HTTPS website | Đã xác minh |
| API Health và Readiness | Đã xác minh |
| Danh mục phim, cụm rạp và suất chiếu | Đã xác minh |
| Poster, trang chi tiết phim và sơ đồ ghế | Đã xác minh |
| Chuyển tiếp API qua Vercel | Đã xác minh |
| Chặn truy cập API riêng tư | Đã kiểm tra |
| API internal và API không tồn tại | Trả lỗi JSON phù hợp |

### Giới hạn triển khai

Cloud Preview không phải môi trường production đầy đủ. Các giao dịch ghi và tài khoản không được mở trên bản Preview. Payment Service, Notification Service và SMTP chưa được nghiệm thu trên cloud.

Kiểm chứng nghiệp vụ tích hợp được thực hiện trên Docker local. Việc triển khai đầy đủ ba dịch vụ độc lập trên cloud chưa thuộc phạm vi đã nghiệm thu của bản triển khai miễn phí này.

Database cloud sử dụng gói miễn phí có thời hạn. Khả năng truy cập website phụ thuộc vào trạng thái hoạt động và giới hạn tài nguyên của nhà cung cấp.

Tài liệu triển khai và kiểm chứng:

- [Deployment Guide](docs/deployment.md)
- [Cloud Preview Evidence](docs/evidence/D-08/README.md)
- [Demo and Deployment Runbook](deploy/demo/README.md)
<!-- D08-STAGING-END -->

## 10. Tài liệu dự án

| Tài liệu | Đường dẫn |
| --- | --- |
| Yêu cầu đồ án | [Requirements](docs/requirements.md) |
| Kiến trúc hệ thống | [Architecture](docs/architecture.md) |
| Thiết kế database | [Database](docs/database.md) |
| Hợp đồng API | [API Contract](docs/api-contract.md) |
| OpenAPI Specification | [OpenAPI](docs/openapi.yaml) |
| Hướng dẫn triển khai | [Deployment](docs/deployment.md) |
| Hướng dẫn kiểm thử | [Testing](docs/testing.md) |
| Hướng dẫn demo | [Demo Runbook](deploy/demo/README.md) |
| Dữ liệu danh mục mẫu | [S08 Catalog](docs/evidence/S-08/README.md) |
| Nguồn hình ảnh và trailer | [Media Attribution](docs/evidence/S-08/media.json) |
| Tài khoản demo | [B12 Demo Accounts](docs/evidence/B-12/README.md) |
| Phân công thành viên | [Team Roles](docs/roles.md) |

## 11. Tổ chức phát triển và đóng góp

Dự án được phát triển thông qua GitHub Issues, feature branches, Pull Requests, cross-review và GitHub Actions.

- [Phân công và trách nhiệm](docs/roles.md)
- [Quy trình đóng góp](docs/contributing.md)
- [Code Owners](.github/CODEOWNERS)
- [GitHub Issues](https://github.com/trnt-pyu/Cinema-Booking-System/issues)
- [Pull Requests](https://github.com/trnt-pyu/Cinema-Booking-System/pulls)

## 12. Phạm vi sử dụng

CineNova được xây dựng phục vụ mục đích học tập, nghiên cứu và trình diễn đồ án môn Phát triển ứng dụng Web tại HCMUS.

Dữ liệu rạp, lịch chiếu và giao dịch trong hệ thống được sử dụng cho mục đích mô phỏng. Hệ thống không cung cấp dịch vụ bán vé thương mại hoặc xử lý thanh toán thực tế.
