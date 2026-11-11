# Docker / Deployment – Foundation

- Compose có `db` PostgreSQL 17, `backend` Node/Express, `frontend` Node/Vite.
- Volumes: PostgreSQL data và node_modules của từng app.
- Ports chỉ bind vào loopback máy host để tránh công khai demo service.
- PostgreSQL tự kiểm tra health (`pg_isready`); backend `/ready` kiểm tra kết nối DB.
- Compose tự chạy migration và seed khi backend khởi động; seed phải idempotent.
- Vite chuyển tiếp `/api` đến backend service trong Docker.
- CI chạy trên GitHub Actions bằng Node 22.22.0 + `npm ci`.

**Chưa phải production:** chưa có HTTPS/hosting, backup/restore, CI/CD tự deploy, phân tách secret, PostgreSQL managed, observability, rollback. Các bước này thuộc D8/D9.
