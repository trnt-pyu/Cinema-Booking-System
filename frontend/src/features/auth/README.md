# Xác thực và hồ sơ

Cung cấp đăng nhập, đăng ký, xác minh email, khôi phục mật khẩu, hồ sơ và phiên dùng chung.

## Tuyến

Theo `frontend/src/app/router.jsx`: `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`; `/profile` yêu cầu đăng nhập. `ProtectedRoute` cũng bảo vệ các tuyến khác theo role.

## Tệp chính

- `AuthPages.jsx`: form auth, khôi phục mật khẩu và xem/sửa hồ sơ.
- `AuthProvider.jsx`: login, refresh, logout và khôi phục phiên; xuất `useAuth`.
- `ProtectedRoute.jsx`: kiểm tra phiên và role.
- `auth.api.js`: HTTP client dùng credentials, Bearer tùy chọn và xử lý lỗi.
- `auth.schemas.js`: schema form; dùng các quy tắc auth chung.

## API

Mặc định prefix `/api/v1` (cấu hình qua `VITE_API_BASE_URL`). `AuthPages.jsx` và `AuthProvider.jsx` gọi qua `auth.api.js`:

- POST `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/refresh`, `/auth/logout`.
- GET và PATCH `/users/me`.

## Test và giới hạn

Test trong feature: `auth.api.test.js`, `auth.ui.test.jsx`, `auth.session.test.jsx`, `auth.cookie-session.test.jsx`, `auth.restore.test.jsx`, `auth.schema-parity.test.js`, `ProfilePage.test.jsx`. `frontend/src/app/router.integration.test.jsx` kiểm tra router tích hợp.

Khôi phục phụ thuộc user ID hợp lệ trong sessionStorage và refresh phía máy chủ. Guard ở client không thay thế kiểm tra quyền phía server. Kết quả test của lần rà này nằm trong `docs/evidence/S-06/role-a/frontend-tests.txt`.

## Phụ thuộc chéo với admin

- `frontend/src/features/auth/AuthPages.jsx:9` import `profileSchema` từ `../admin/user.schemas.js` cho form profile (`:345`).
- `frontend/src/features/auth/AuthProvider.jsx:3` import `setAdminAccessToken` từ `../admin/admin.api.js` để đồng bộ token cho client admin (`:54`, `:61`, `:80`, `:97`, `:117`, `:123`).
