# Testing – Foundation

## Đã có

- Backend Vitest + Supertest: health, ready (mock DB), 501 route.
- Backend Vitest: kiểm tra payload Ticket Contract (mock).
- Frontend Vitest: formatVnd.
- ESLint chạy trên frontend/backend.
- GitHub Actions cài dependencies từ lockfiles, lint/test và build frontend.

## Chưa có (giai đoạn sau)

- Integration tests chạy PostgreSQL thật, auth/RBAC, concurrent booking/hold.
- React Testing Library, Playwright trên Compose.
- Coverage 60% dịch vụ API; security checklist + performance.

Bằng chứng kiểm thử thực tế phải được tạo sau khi chạy trên môi trường nhóm; không ghi số liệu giả vào báo cáo.
