# Đưa Foundation D1–D4 lên GitHub bằng Windows PowerShell

Repo đã kiểm tra: `https://github.com/trnt-pyu/Cinema-Booking-System` (nhánh mặc định `main`, ban đầu chỉ có README).

## 1. Chuẩn bị

- Cài Git, Docker Desktop, Node.js **22.22.0 trở lên**.
- Tải ZIP `Cinema_Foundation_D1-D4.zip` về thư mục Downloads và **Extract All**.
- Các lệnh sau thực hiện trong Windows PowerShell.

## 2. Clone repo, tạo branch

```powershell
cd $HOME\Desktop
git clone https://github.com/trnt-pyu/Cinema-Booking-System.git
cd Cinema-Booking-System
git switch -c chore/D-01-foundation
```

## 3. Copy đủ các file (bao gồm `.github` và `.gitignore`)

Giả sử ZIP đã được giải nén vào `$HOME\Downloads\Cinema_Foundation_D1-D4` và trong đó có thư mục `cinema-foundation-d1-d4`:

```powershell
$src = "$HOME\Downloads\Cinema_Foundation_D1-D4\cinema-foundation-d1-d4"
Get-ChildItem -LiteralPath $src -Force | Copy-Item -Destination . -Recurse -Force
```

Nếu giải nén sang vị trí khác, sửa đường dẫn `$src`. Lệnh này cố ý thay thế README mẫu hai dòng hiện có bằng README setup chi tiết.

## 4. Cài dependencies, sinh lockfile

```powershell
cd backend
npm install
npm run lint
npm run test:ci
cd ..\frontend
npm install
npm run lint
npm run test:ci
npm run build
cd ..
```

Kết quả cần có: `backend/package-lock.json` và `frontend/package-lock.json` được tạo. Nếu một lệnh báo lỗi, sửa lỗi trước khi mở PR.

## 5. Chạy Compose và kiểm thử API

Mở Docker Desktop, đợi Docker Engine sẵn sàng, rồi:

```powershell
docker compose up --build -d
docker compose ps
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/ready
```

Mở `http://localhost:5173` và `http://localhost:5173/booking/demo`.

`GET /api/v1/movies` phải trả `501` có chủ đích: nghiệp vụ chưa được làm trong D1–D4. Kiểm tra phản hồi bằng:

```powershell
curl.exe -i http://localhost:3000/api/v1/movies
```

Xem log nếu có lỗi: `docker compose logs --tail 100 backend`.

## 6. Commit và tạo Pull Request

```powershell
git status
git add -A
git commit -m "chore(foundation): initialize React Express PostgreSQL Docker and CI"
git push -u origin chore/D-01-foundation
```

Lên trang repository → **Pull requests** → **Compare & pull request** → base `main`, compare `chore/D-01-foundation` → mô tả thay đổi → mời reviewer Role A/B/C → chờ CI xanh → merge vào `main`.

Sau merge, ba thành viên còn lại chạy:

```powershell
git clone https://github.com/trnt-pyu/Cinema-Booking-System.git
cd Cinema-Booking-System
```

Nếu đã clone sẵn: `git switch main` và `git pull origin main`.

## Những lỗi thường gặp

- `npm ERR! Unsupported engine`: phiên bản Node chưa đạt 22.22.0.
- `npm ci` fail trên GitHub Actions: chưa commit package-lock trong cả hai ứng dụng.
- `port is already allocated`: cổng 3000, 5173 hoặc 5433 đã được ứng dụng khác sử dụng.
- `/ready` trả 503: kiểm tra `db` đã healthy, DATABASE_URL và migration logs.
- Docker bị lỗi sau khi sửa package.json: chạy lại `docker compose up --build` và nếu cần xóa volume `backend_node_modules`/`frontend_node_modules` (không xóa PostgreSQL data).
- `git push` bị từ chối: kiểm tra quyền Write và đăng nhập GitHub bằng credential helper.
