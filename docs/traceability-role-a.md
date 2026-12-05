# S-07: Requirements Traceability Matrix, phần Role A

Phạm vi: các yêu cầu thuộc Role A (Auth, Cinema, RBAC, Shared UI, kiến trúc frontend) theo Issue #123 (S-07). Role B điều phối ma trận chung và gộp phần này vào đó.

## Nguồn và giới hạn
- Nguồn yêu cầu là các tài liệu của nhóm: [requirements.md](requirements.md) (các mục §3, §4, §6, §7), tab "01 - Requirement & Use case" trong Google Docs `Cinema_Booking_Project_Website`, và tài liệu phân chia role `[WEB APP DEV] CINEMA TICKET BOOKING SYSTEM` (tab "PHÂN CHIA ROLE", dùng cho mục 7). **Đề bài gốc của giảng viên không có trong repository hay hai tài liệu trên**, nên chưa đối chiếu được từng dòng với đề gốc. Khi có đề gốc, cần rà lại ma trận này với mục 1 đến 4 của đề.
- ID dùng `RA-xx` (Role A). Cột "Mục" trỏ tới `requirements.md`.
- Mọi yêu cầu dưới đây là **bắt buộc** (Mandatory) theo `requirements.md`, trừ khi ghi khác.
- Tested commit: các lần chạy được thực hiện ngày 2026-12-06 trên `main` tại `b0d033c` (backend `npm ci` rồi `npm run test:coverage`: 33 file, 302 test đạt; frontend `npm ci`, lint, `npx vitest run`: 26 file, 170 test đạt, build thành công, chunk chính 345.55 kB / 107.59 kB gzip). Bằng chứng cũ của commit trước (ví dụ B-09 tại `b99d852`) **không** được dùng để chứng nhận runtime hiện tại.
- Trạng thái dùng bốn mức: **Đạt** (có code, có test chạy được trên `b0d033c`), **Một phần**, **Chưa có**, **Chưa xác minh**. Có code mà thiếu test hoặc bằng chứng chạy thật thì không ghi Đạt.
- PR đang mở được ghi rõ là "PR mở"; nội dung của chúng chưa nằm trên `main`.

## 1. Tài khoản và phân quyền (§3.1, §7.1)

| ID | Mục | Yêu cầu | Issue / PR | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|---|
| RA-01 | §3.1 | Customer đăng ký tài khoản | #4 (A-03) · PR #70 | `backend/src/modules/auth/auth.routes.js` (`POST /auth/register`), `auth.service.js`; `frontend/src/features/auth/AuthPages.jsx` | `backend/tests/auth.routes.test.js`, `auth.service.test.js`, `auth.validation.test.js`; `frontend/src/features/auth/auth.ui.test.jsx` | Một phần | Đăng ký cần SMTP; thiếu `SMTP_HOST`/`SMTP_FROM` thì trả `503 NOTIFICATION_UNAVAILABLE`. Chưa chạy đăng ký thật với Mailpit trên `main`. Role D xác nhận Mailpit trong Docker Compose. |
| RA-02 | §3.1 | Xác thực email | #4 (A-03) · PR #70 | `POST /auth/verify-email`, `auth.service.js`; trang verify-email | Cùng bộ test RA-01 | Một phần | Cùng điều kiện SMTP như RA-01; chưa chạy luồng nhận mã thật. |
| RA-03 | §3.1 | Đăng nhập | #4 (A-03), #9 (A-04) | `POST /auth/login`; `AuthProvider.jsx`, trang login | `auth.routes.test.js`, `auth.security.test.js`; `auth.session.test.jsx`, `auth.ui.test.jsx` | Đạt | Đã chạy trên Chrome thật trong evidence của PR mở #124; chưa chạy trên staging và HTTPS. |
| RA-04 | §3.1 | Đăng xuất | #9 (A-04) | `POST /auth/logout` (thu hồi refresh token), `AuthProvider.jsx` | `auth.refresh.test.js`, `auth.cookie.test.js`; `auth.session.test.jsx` | Đạt | Không có. |
| RA-05 | §3.1 | Quản lý hồ sơ cá nhân | #11 (A-06) · PR #80 | `GET /users/me` (`backend/src/modules/user/user.routes.js`); trang `/profile` | `backend/tests/user.profile.test.js`; `auth.ui.test.jsx` | Một phần | Chỉ **xem** hồ sơ (email, role, trạng thái email); bảng `users` không có tên hay số điện thoại và không có endpoint cập nhật hồ sơ hay đổi mật khẩu. Nhóm cần chốt "quản lý hồ sơ" gồm những gì rồi tạo Issue nếu cần sửa. |
| RA-06 | §3.1 | Lịch sử đặt vé của Customer | #117 (A-11) · PR mở #124 | Giao diện `frontend/src/features/account/` (PR mở) | Test và Chrome thật trong PR #124 với dữ liệu đặt vé giả | Chưa có (trên `main`) | Backend `GET /bookings/me` chưa tồn tại và OpenAPI chưa có schema (C-08, #31, Role C). Sau khi Role C xong cần chạy lại với API thật. |
| RA-07 | §7.1 | Access token JWT 15 phút, lưu trong bộ nhớ, kiểm tra `iss`/`aud`/`exp` | #9 (A-04) · PR #74 | `backend/src/config/auth.js` (`ACCESS_TOKEN_TTL_SECONDS = 900`), `auth.service.js` (jose), `backend/src/middleware/auth.middleware.js`; token giữ trong state React ở `AuthProvider.jsx` | `auth.service.test.js`, `auth.security.test.js` | Đạt | Sau khi tải lại trang phiên chưa tự khôi phục trên `main`; PR mở #124 xử lý việc này. |
| RA-08 | §7.1 | Refresh token dạng cookie `HttpOnly`, `SameSite=Strict`, `Path` giới hạn, xoay vòng, phát hiện dùng lại, kiểm tra Origin | #73 · PR #74, #89 | `backend/src/modules/auth/auth.cookie.js`, `auth.service.js`, middleware Origin | `auth.cookie.test.js`, `auth.refresh.test.js`, `auth.cors.test.js` | Một phần | Cờ `Secure` chỉ bật khi `FRONTEND_ORIGIN` là HTTPS (`auth.cookie.js`). Chưa kiểm tra trên staging HTTPS thật; Role D xác nhận. |
| RA-09 | §3.1, §7.1 | Kiểm tra role, quyền sở hữu dữ liệu, phạm vi rạp (IDOR) trên API cần bảo vệ | #12 (A-07) · PR #91; #13 (A-08) · PR #107; PR mở #113 (S-05) | `auth.middleware.js` (đọc `staff_assignments` trong middleware), `adminOnly` trong `cinema.routes.js` | `a07.rbac-check.mjs`, `a07.scope-check.mjs` (integration, cần PostgreSQL); `auth.security.test.js` | Một phần | Test tích hợp IDOR toàn diện nằm ở PR mở #113. Các script `a07.*` cần PostgreSQL và chưa được chạy lại trong lần kiểm tra này. |
| RA-10 | §3.1 | Admin quản lý tài khoản và phân công Staff/Manager cho cụm rạp | #12 (A-07) · PR #91 | `backend/src/modules/user/admin-user.routes.js`, `frontend/src/features/admin/AdminUsersPage.jsx` | `backend/tests/admin-user.routes.test.js`, `AdminUsersPage.test.jsx` | Đạt | Chạy thật với DB nằm trong luồng S-03/S-05 (PR mở #112, #113). |
| RA-11 | §7.1 | CORS theo origin, CSRF phù hợp endpoint dùng cookie | #73 · PR #89 | `backend/src/middleware/` (`corsOptions`), `backend/src/modules/auth/` (`requireTrustedOrigin`) | `auth.cors.test.js` | Đạt | Rate limit thuộc D-09 (PR mở #98, Role D). |

## 2. Cụm rạp, phòng, ghế (§3.2)

| ID | Mục | Yêu cầu | Issue / PR | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|---|
| RA-12 | §3.2 | Admin quản lý cụm rạp, phòng chiếu, sơ đồ ghế | #10 (A-05) · PR #72; #11 (A-06) · PR #80 | `backend/src/modules/cinema/*`; `frontend/src/features/cinema/AdminCinemaPages.jsx` | `backend/tests/cinema.test.js`, `cinema.service.test.js`; `frontend/src/features/cinema/cinema.ui.test.jsx`, `cinema.api.test.js` | Đạt | Thêm xác nhận trước khi xóa nằm ở PR mở #125. |
| RA-13 | §3.2 | Ghế thường, VIP, ghế đôi theo cặp | #10 (A-05) · PR #72 | `cinema.schema.js` (`seatType` standard, vip, couple; kiểm tra `couplePairId` đúng cặp) | `cinema.test.js`, `cinema.service.test.js` | Đạt | Việc giữ và bán ghế đôi nguyên tử thuộc Role C (C-04, C-05). |
| RA-14 | §3.2 | Khách xem danh sách cụm rạp và chuyển sang phim theo rạp | #114 (A-10) · PR #116 | `frontend/src/features/cinema/CinemaListPage.jsx`, `GET /api/v1/cinemas` | `CinemaListPage.test.jsx`; evidence `docs/evidence/A-10/` (Chrome thật, 360/768/1280) | Một phần | Issue #114 còn mở chờ nghiệm thu tích hợp. Lọc phim theo rạp có hai lỗi của Role B (Issue #115). |

## 3. Frontend theo yêu cầu kỹ thuật (§6, §7.4)

| ID | Mục | Yêu cầu | Issue / PR | Bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|
| RA-15 | §6 | React 19, Vite, JSX, ES Modules | A-02 | `frontend/package.json`: react `^19.2.7`, vite `^8` | Đạt | Không có. |
| RA-16 | §6 | React Router 8 Data Router | #118 (A-12) | `react-router ^8.0.0`, `createBrowserRouter` trong `frontend/src/app/router.jsx` | Một phần | Trên `main` chưa có `loader`/`action`; PR mở #125 thêm loader đầu tiên cho `/cinemas`. Đánh giá thêm tuyến khác. |
| RA-17 | §6 | TanStack Query 5 | A-06 | `@tanstack/react-query ^5.0.0` | Đạt | Rà key và invalidation: PR mở #125 xử lý cụm rạp, các cache ngoài cụm rạp chưa rà. |
| RA-18 | §6, §7.4 | react-hook-form và Zod, lỗi hiển thị cạnh trường | #118 (A-12) | `react-hook-form ^7.92.0`, `zod ^4.6.7`; dùng ở `AuthPages.jsx` và `AdminCinemaPages.jsx` | Một phần | Form giá, phim, suất chiếu của Role B dùng form thủ công; các form này chưa chuyển. PR mở #125 thêm test so khớp schema frontend và backend. |
| RA-19 | §6 | Tailwind CSS 4, shadcn/ui | A-02 | `tailwindcss ^4.0.0`, `frontend/components.json`, `frontend/src/components/ui/` | Đạt | Không có. |
| RA-20 | §6 | Giao diện chính là React SPA render ở client, không dùng framework full-stack | #118 (A-12) | `frontend/src/main.jsx` dùng `createRoot`; không có Next.js | Đạt | Trang chia sẻ phim phía máy chủ (PR mở #125) là entry riêng ở backend, SPA vẫn CSR. |
| RA-21 | §6 | Frontend không truy cập PostgreSQL trực tiếp | A-06 | Tìm trong `frontend/src` không thấy import `pg` hay `knex` | Đạt | Không có. |
| RA-22 | §7.4 | Kiểm tra giao diện ở 360, 768, 1280 px; label, lỗi cạnh trường, loading/error | #14 (A-09), #114 (A-10) | `docs/evidence/A-09/` (admin ở ba độ rộng), `docs/evidence/A-10/` | Một phần | Trang Auth và admin khác ngoài `docs/evidence/A-09` được kiểm tra trong PR mở #125 (`docs/evidence/A-12/`). Chưa đo contrast WCAG AA và chưa kiểm tra trình đọc màn hình. |
| RA-23 | §7.4 | Xác nhận trước thao tác không thể hoàn tác | #118 (A-12) | Trên `main`, xóa rạp/phòng có hộp xác nhận; thay sơ đồ ghế đã có chưa có | Một phần | PR mở #125 bổ sung; chuyển trạng thái suất chiếu và soát vé (Role B, D) chưa có xác nhận. |
| RA-24 | §6 | Context, useReducer và Flux cho luồng Booking | #118 (A-12) | Chưa có reducer; `docs/frontend-architecture.md` (PR mở #125) mô tả máy trạng thái đề xuất | Chưa có | Thuộc C-07 (#105, Role C). Cần thống nhất trước khi viết reducer. |

## 4. Kiểm thử (§7.2) cho các module Role A

| ID | Yêu cầu | Bằng chứng trên `b0d033c` | Trạng thái | Việc còn lại |
|---|---|---|---|---|
| RA-25 | Tối thiểu 2 unit test mỗi module | Auth: 8 file test (`backend/tests/auth.*.test.js`); Cinema: `cinema.test.js`, `cinema.service.test.js`; User: `user.profile.test.js`, `admin-user.routes.test.js` | Đạt | Không có. |
| RA-26 | Component test bằng React Testing Library, tối thiểu 2 component | `CinemaListPage.test.jsx`, `AdminUsersPage.test.jsx`, `design-system.test.jsx`, `dialog.test.jsx`, `auth.ui.test.jsx` | Đạt | Không có. |
| RA-27 | Độ bao phủ phần API tối thiểu 60%; ghi kết quả thật | Chạy `npm run test:coverage` (backend, 302 test): `src/modules/auth` Stmts 79.36 · Branch 68.96; `src/modules/cinema` 66.9 · 62.12; `src/modules/user` 72.81 · 41.23; `src/middleware` 87.82 · 81.94. **Toàn backend: Stmts 54.99 · Branch 46.07 · Funcs 55.73 · Lines 56.46**. Log: `docs/evidence/S-07/backend-coverage.txt` | Một phần | Các module Role A đạt ngưỡng về Statements (riêng nhánh của `user` thấp, 41.23%) nhưng **toàn backend dưới 60%**; cần cả nhóm bổ sung test (chủ yếu module của Role C và D) hoặc xác nhận cách tính với giảng viên. |
| RA-28 | Bảng kiểm thử bảo mật JWT, refresh, RBAC, IDOR, XSS, CORS, CSRF | Xem `docs/testing.md`; phần Auth: `auth.security.test.js`, `auth.cookie.test.js`, `auth.cors.test.js` | Một phần | IDOR chờ PR mở #113; rate limit chờ PR mở #98; XSS cho trang chia sẻ phim ở PR mở #125. |
| RA-29 | Playwright cho các luồng nghiệp vụ chính | Playwright không nằm trong dependency của repo; luồng E2E thuộc D-10 (PR mở #99) | Chưa có | Role D. Các lần chạy Chrome thật của Role A dùng script ngoài repo (xem evidence A-10, PR mở #124, #125). |

## 4b. Hạng mục Role A trong tài liệu phân chia role (nguồn: tab "PHÂN CHIA ROLE", Role A mục A đến D)

| ID | Yêu cầu | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|
| RA-30 | Bảng User, RefreshSession, Cinema, Room, Seat, StaffAssignment | `backend/db/migrations/20261111000100_auth_cinema.cjs`, `20261117000100_auth_sessions_verification_assignments.cjs`, `20261123000100_seat_couple_pairs.cjs`; ERD trong `docs/database.md` | Test backend dùng các bảng này; migration chạy được ở bằng chứng A-10 (PostgreSQL 17) | Đạt | Không có. |
| RA-31 | Component dùng chung: Button, Input, Select, Dialog, Card, Table, Form | `frontend/src/components/ui/{button,input,select,dialog,card,table,form}.jsx` (kèm label, badge, textarea) | `design-system.test.jsx`, `dialog.test.jsx` (đạt trong lần chạy 170/170) | Đạt | Component Form dùng react-hook-form ở trang Auth và Cinema; form của Role B xem RA-18. |
| RA-32 | Trang UI Showcase hiển thị component mẫu | `frontend/src/features/showcase/UiShowcase.jsx`, route `/ui-showcase` trong `router.jsx` | `layouts.test.js` kiểm tra route; ảnh ở `docs/design-system.md` §6 (chụp ở commit cũ) | Một phần | Chưa có test riêng cho nội dung trang; ảnh 360/768/1280 chưa chụp lại trên `main` hiện tại. |
| RA-33 | Protected Routes và điều hướng theo quyền | `frontend/src/features/auth/ProtectedRoute.jsx`, `router.jsx` (`roles` cho `/profile`, khu admin) | `auth.session.test.jsx`, `router.integration.test.jsx` | Đạt | Phục hồi phiên sau khi tải lại trang nằm ở PR mở #124. |
| RA-34 | Tài liệu OpenAPI cho module Auth, Cinema, User | `docs/openapi.yaml`: 14 đường dẫn của Role A (`/auth/*`, `/users/me`, `/admin/users*`, `/cinemas*`, `/rooms*`) | Chưa có kiểm tra tự động so khớp OpenAPI với code | Một phần | Cần một bước kiểm tra (ví dụ test hợp đồng) để chắc OpenAPI không lệch code. `GET /bookings/me` chưa có schema (Role C, xem RA-06). |
| RA-35 | Báo cáo bảo mật (lộ trình ngày 21 đến 24: "Auth Tests, Security Report") | Chưa có tài liệu riêng; bảng kiểm thử bảo mật nằm trong `docs/testing.md` | `auth.security.test.js`, `auth.cookie.test.js`, `auth.cors.test.js` | Chưa có | Cần viết báo cáo bảo mật cho module Auth sau khi PR #113 (IDOR) merge, ghi rõ phạm vi đã kiểm tra và chưa kiểm tra. |
| RA-36 | Kiểm thử IDOR theo phạm vi cụm rạp | `auth.middleware.js` (đọc `staff_assignments`) | `a07.rbac-check.mjs`, `a07.scope-check.mjs`; test tích hợp rộng hơn ở PR mở #113 | Một phần | Cùng việc còn lại như RA-09. |

## 5. Phát hiện cho ma trận chung (ngoài phạm vi sửa của Role A)
1. **Coverage toàn backend 54.99% < 60%** (RA-27). Ở B-09 (`b99d852`) là 60.36%; phần tăng thêm từ sau đó chưa đủ test.
2. **`recharts` không có trong `frontend/package.json`**, trong khi §6 yêu cầu Recharts. Tài liệu phân chia role không liệt kê Recharts trong công nghệ giao diện. Role B kiểm tra phần báo cáo đang dùng thư viện biểu đồ nào và xin xác nhận giảng viên nếu khác.
3. **`docs/requirements.md` §9 đã lỗi thời** ở nhiều dòng: A-07 (#91), C-03 đến C-06, D-07, D-08 đã merge nhưng vẫn nằm ở mục "PR đang mở". Dòng của A-07 đã được sửa trong PR này; các dòng còn lại do Role C và D cập nhật.
4. **Backend `GET /bookings/me` chưa có** (RA-06) nên lịch sử đặt vé và luồng 2 chưa chạy được đầu cuối.
5. **Đăng ký và xác thực email phụ thuộc SMTP** (RA-01, RA-02); luồng 2 cần Mailpit hoạt động.
6. **Lệch giữa các tài liệu của nhóm** (cần Role C, Role B xác nhận): tab "Booking & Payment Flow" ghi trạng thái đơn là `confirm` còn OpenAPI dùng `confirmed`, và liệt kê trạng thái thanh toán `pending/succeeded/failed` còn OpenAPI có thêm `refunded`; tài liệu phân chia role ghi kế hoạch 24 ngày còn `docs/roles.md` ghi 28 ngày.

## 6. Việc cần có Issue riêng (chưa tạo)
- Quyết định phạm vi "quản lý hồ sơ" (RA-05).
- Chuyển các form của Role B sang react-hook-form và Zod (RA-18), định dạng ngày và tiền còn trùng lặp ở các file của Role B, C, D (xem `docs/frontend-architecture.md`).
- Bổ sung test để toàn backend đạt 60% (RA-27).
- Rà Recharts và Playwright so với §6 (RA-29, mục 5.2).
- Viết báo cáo bảo mật cho module Auth (RA-35) và kiểm tra tự động OpenAPI so với code (RA-34).
- Đo contrast WCAG AA và kiểm tra trình đọc màn hình (RA-22).
