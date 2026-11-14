# Hướng Dẫn Thiết Lập & Làm Việc Trên Windows PowerShell

Tài liệu hướng dẫn các thành viên clone, cài đặt môi trường, chạy kiểm thử và đóng góp mã nguồn cho dự án **Cinema Ticket Booking System** trên hệ điều hành Windows.

- **Repository chính thức:** `https://github.com/trnt-pyu/Cinema-Booking-System.git`
- **Nhánh tích hợp chính:** `main`

---

## 1. Yêu Cầu Môi Trường

- **Node.js:** Phiên bản LTS `22.22.0 trở lên` (kiểm tra bằng `node -v`).
- **npm:** Đi kèm Node (kiểm tra bằng `npm -v`).
- **Git for Windows:** Cài đặt và cấu hình `credential.helper = manager`.
- **Docker Desktop:** Khởi động và đảm bảo Docker Engine ở trạng thái `Running`.

---

## 2. Clone Repository & Thiết Lập Nhánh

Mở Windows PowerShell:

```powershell
# Clone mã nguồn từ repository chính thức
git clone https://github.com/trnt-pyu/Cinema-Booking-System.git
cd Cinema-Booking-System

# Tạo nhánh làm việc mới theo đúng quy ước (ví dụ: feat/B-03-movie-api)
git switch -c feat/ROLE-ISSUE-description
```

---

## 3. Cài Đặt Dependencies Bằng `npm ci`

Repository đã được commit sẵn hai file khóa `backend/package-lock.json` và `frontend/package-lock.json` chuẩn. **Bắt buộc sử dụng lệnh `npm ci`** (thay vì `npm install`) để đảm bảo toàn bộ thành viên và hệ thống GitHub Actions CI cài đặt chính xác 100% cùng phiên bản thư viện:

```powershell
# Cài đặt dependencies cho backend
cd backend
npm ci
npm run lint
npm run test:ci

# Cài đặt dependencies cho frontend
cd ..\frontend
npm ci
npm run lint
npm run test:ci
npm run build

cd ..
```

> **Lưu ý:** Lệnh `npm ci` sẽ báo lỗi nếu `package-lock.json` bị thiếu hoặc không khớp với `package.json`. Nếu cần cài thêm thư viện mới, hãy chạy `npm install <package-name>` rồi commit cả `package.json` và `package-lock.json`.

---

## 4. Chạy Kiểm Thử Môi Trường Docker Compose

Khởi động hệ thống local:

```powershell
# Build và chạy các containers
docker compose up --build -d

# Kiểm tra trạng thái hoạt động
docker compose ps

# Kiểm tra API kiểm tra sức khỏe
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/ready
```

Mở trình duyệt:
- Giao diện chính: `http://localhost:5173`
- Bảng điều khiển quản trị: `http://localhost:5173/admin`
- UI Showcase: `http://localhost:5173/ui-showcase`

---

## 5. Quy Trình Commit & Tạo Pull Request

Tuân thủ nghiêm ngặt quy tắc [contributing.md](file:///d:/Cinema-Booking-System/docs/contributing.md):

```powershell
# Kiểm tra các file thay đổi
git status

# Thêm file và commit theo chuẩn conventional commits
git add .
git commit -m "feat(scope): mô tả ngắn gọn nội dung thay đổi (#issue_number)"

# Đẩy branch lên GitHub
git push -u origin feat/ROLE-ISSUE-description
```

Sau khi push:
1. Truy cập [trnt-pyu/Cinema-Booking-System](https://github.com/trnt-pyu/Cinema-Booking-System).
2. Nhấn **Compare & pull request**.
3. Điền mô tả theo mẫu PR Template, gắn Issue tương ứng và mời thành viên liên quan review.
4. Chờ toàn bộ các bài kiểm tra GitHub Actions CI chuyển sang màu xanh (**PASS**) trước khi merge.

---

## 6. Xử Lý Các Sự Cố Thường Gặp Trên Windows

- **`npm ERR! Unsupported engine`:** Phiên bản Node.js hiện tại nhỏ hơn 22.22.0. Hãy tải và cài đặt bản Node.js 22 LTS mới nhất.
- **`Port is already allocated`:** Cổng 3000, 3001, 3002, 5173 hoặc 5433 đang bị ứng dụng khác chiếm dụng. Kiểm tra bằng lệnh:
  ```powershell
  Get-NetTCPConnection -LocalPort 5433,3000,5173
  ```
- **Lỗi CRLF / LF line endings:** Cấu hình Git tự động chuẩn hóa ký tự xuống dòng:
  ```powershell
  git config --global core.autocrlf true
  ```
- **`/ready` trả HTTP 503:** Container database `db` chưa sẵn sàng hoặc migration chưa hoàn tất. Kiểm tra log bằng lệnh `docker compose logs -f db`.
