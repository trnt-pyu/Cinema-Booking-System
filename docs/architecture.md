# Architecture – Foundation (D1–D4)

```text
Browser ── /api/v1/* ──> Vite dev proxy ──> Express 5 ──> PostgreSQL 17
  │                                  │
  └── React SPA (React Router 8)      ├── A: auth/cinema (501 stub)
                                     ├── B: movie/showtime (501 stub)
                                     ├── C: booking (501 stub)
                                     └── D: ticket (501 stub)
```

- Dev local: Frontend `localhost:5173`, backend `localhost:3000`, PostgreSQL `localhost:5433`.
- Containers liên hệ theo DNS tên service: `frontend`, `backend`, `db`.
- `GET /api/v1/health` = liveness HTTP của Express.
- `GET /api/v1/ready` = thử `SELECT 1` vào PostgreSQL.
- Feature UI hiện dùng mock data; không gọi DB trực tiếp.
- Frontend Architecture:
  - `PublicLayout`: Khung giao diện công khai dành cho Guest và Customer (Phim, Rạp, Đặt vé, Tra cứu vé).
  - `DashboardLayout`: Khung giao diện quản trị phân quyền cho Admin, Cinema Manager và Staff.
  - Cấu trúc router tại `frontend/src/app/router.jsx` hỗ trợ đầy đủ các phân hệ Role A, B, C, D.
- Sau D4: Services/Repositories, Zod validation, JWT/RBAC, OpenAPI, booking transaction, background tasks được thêm qua Issue riêng.

**Lưu ý về production:** Compose ở D1–D4 chạy Vite development server để HMR; chưa phải cấu hình deploy production. Chưa có SSL, hardening, secret management, payment gateway.
