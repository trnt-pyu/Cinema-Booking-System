# S-07: Requirements Traceability Matrix, phần Role A

Phạm vi: các yêu cầu thuộc Role A (Auth, Cinema, RBAC, Shared UI, kiến trúc frontend) theo Issue #123 (S-07). Role B điều phối ma trận chung và gộp phần này vào đó.

## Nguồn và giới hạn
- Nguồn yêu cầu: **đề bài = tab "01 - Requirement & Use case" mục 1 đến 4** trong Google Docs `Cinema_Booking_Project_Website` (tổng quan, 5 vai trò, UC-01 đến UC-12, 5 luồng demo; nhóm xác nhận đây là đề bài). Các mục 5 đến 9 của tab đó, [requirements.md](requirements.md) và tab "PHÂN CHIA ROLE" của tài liệu `[WEB APP DEV] CINEMA TICKET BOOKING SYSTEM` là bản diễn giải và phân công của nhóm, dùng để chi tiết hóa (mục cột "Mục" trỏ tới `requirements.md`).
- ID dùng `RA-xx` (Role A). Cột "Mục" trỏ tới `requirements.md`.
- Mọi yêu cầu dưới đây là **bắt buộc** (Mandatory) theo `requirements.md`, trừ khi ghi khác.
- Tested commit: các lần chạy được thực hiện ngày 2026-12-06 trên `main` tại `b0d033c`; script tích hợp Role A trên PostgreSQL 17 tạm: 11/11 đạt (`docs/evidence/S-07/role-a-integration.txt`); backend `npm ci` rồi `npm run test:coverage`: 33 file, 302 test đạt; frontend `npm ci`, lint, `npx vitest run`: 26 file, 170 test đạt, build thành công, chunk chính 345.55 kB / 107.59 kB gzip). Bằng chứng cũ của commit trước (ví dụ B-09 tại `b99d852`) **không** được dùng để chứng nhận runtime hiện tại.
- Trạng thái dùng bốn mức: **Đạt** (có code, có test chạy được trên `b0d033c`), **Một phần**, **Chưa có**, **Chưa xác minh**. Có code mà thiếu test hoặc bằng chứng chạy thật thì không ghi Đạt.
- Lưu ý mốc đo: số liệu coverage, script tích hợp, bundle và Lighthouse được đo trên `b0d033c`, **trước khi** D-09 (#98) và #126 vào `main` (`ebeccc8`). Từ `b0d033c` đến `ebeccc8`, các file trong `backend/src/modules/auth` và `backend/src/middleware` không đổi. Các số trong bảng này chưa được đo lại trên `ebeccc8`.
- Cập nhật sau khi gộp `main` `152b637` (2026-12-07): RA-06, RA-24 và `requirements.md` §9 chỉ đổi trạng thái/liên kết theo PR đã merge. **Không đo lại** coverage, Lighthouse hay test; các số liệu vẫn là của `b0d033c`. Coverage backend 54.99% (< 60%) cần đo lại trước khi chốt #123.
- PR đang mở được ghi rõ là "PR mở"; nội dung của chúng chưa nằm trên `main`.
- **Ai chạy kiểm thử:** mọi kết quả trong tài liệu này (unit, tích hợp PostgreSQL, coverage, Chrome thật) do **Role A, tác giả của PR này, tự chạy** trên máy cục bộ. **Chưa có reviewer nào chạy lại độc lập.** Cột trạng thái "Đạt" nghĩa là tác giả đã chạy và thấy đạt, chưa phải nghiệm thu của nhóm; CI của PR chỉ chứng minh lệnh lint/test mặc định đạt. Khi reviewer chạy lại, ghi người chạy, commit và ngày vào `docs/evidence/S-07/`.

## 0. Đối chiếu Use Case và Flow của đề bài (tab 01, mục 2 đến 4) với phần Role A

| Đề bài | Phần Role A | Dòng ma trận | Tình trạng tóm tắt |
|---|---|---|---|
| Mục 2: 5 vai trò, quyền xác minh ở backend | Xác thực, RBAC, phạm vi cụm rạp | RA-03, RA-07, RA-09, RA-11, RA-33 | Đạt; phiên sau khi tải lại ở PR #124 (đã merge sau mốc đo) (chỉ còn phần khôi phục phiên) |
| UC-02 Đăng ký, xác thực email, đăng nhập (Flow 02) | Auth API và trang Auth | RA-01 đến RA-04, RA-38 | Một phần: email thật phụ thuộc SMTP |
| UC-03 Hồ sơ, lịch sử đặt vé (A, C) | Hồ sơ, giao diện lịch sử | RA-05, RA-06 | Một phần / Chưa có (chờ API Role C) |
| UC-04 Sơ đồ ghế (A, B, C) | Phòng chiếu, ghế thường/VIP/đôi | RA-12, RA-13 | Đạt phần cấu hình ghế |
| UC-08 Staff soát vé, danh sách khán giả (A, D) | Phạm vi cụm rạp của Staff | RA-09, RA-36, RA-39 | Đạt phần phân quyền; soát vé thuộc Role D |
| UC-09 Manager vận hành suất chiếu (A, B) | Phạm vi cụm rạp của Manager | RA-09, RA-39 | Đạt phần phân quyền; nghiệp vụ suất chiếu thuộc Role B |
| UC-11 Admin quản lý rạp, phòng, ghế (A, B) | CRUD cụm rạp, phòng, ghế | RA-12, RA-37 | Đạt |
| UC-12 Admin quản lý tài khoản, phân quyền (A, B) | Quản lý người dùng | RA-10 | Đạt |
| Flow 01 bước 1 đến 3 (Admin đăng nhập, tạo rạp, phòng, ghế) | Như trên | RA-03, RA-12, RA-37 | Đạt |
| Flow 05 (Manager/Staff đúng cụm rạp) | Phân quyền theo cụm rạp | RA-39 | Đạt phần phân quyền |
| UC-01, UC-05, UC-06, UC-07, Flow 03, 04 | Không thuộc Role A | | Role B, C, D |

## 1. Tài khoản và phân quyền (§3.1, §7.1)

| ID | Mục | Yêu cầu | Issue / PR | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|---|
| RA-01 | §3.1 | Customer đăng ký tài khoản | #4 (A-03) · PR #70 | `backend/src/modules/auth/auth.routes.js` (`POST /auth/register`), `auth.service.js`; `frontend/src/features/auth/AuthPages.jsx` | `backend/tests/auth.routes.test.js`, `auth.service.test.js`, `auth.validation.test.js`; `frontend/src/features/auth/auth.ui.test.jsx` | Một phần | Đăng ký cần SMTP; thiếu `SMTP_HOST`/`SMTP_FROM` thì trả `503 NOTIFICATION_UNAVAILABLE`. Chưa chạy đăng ký thật với Mailpit trên `main`. Role D xác nhận Mailpit trong Docker Compose. |
| RA-02 | §3.1 | Xác thực email | #4 (A-03) · PR #70 | `POST /auth/verify-email`, `auth.service.js`; trang verify-email | Cùng bộ test RA-01 | Một phần | Cùng điều kiện SMTP như RA-01; chưa chạy luồng nhận mã thật. |
| RA-03 | §3.1 | Đăng nhập | #4 (A-03), #9 (A-04) | `POST /auth/login`; `AuthProvider.jsx`, trang login | `auth.routes.test.js`, `auth.security.test.js`; `auth.session.test.jsx`, `auth.ui.test.jsx` | Đạt | Đã chạy trên Chrome thật trong evidence của PR #124 (đã merge sau mốc đo); chưa chạy trên staging và HTTPS. |
| RA-04 | §3.1 | Đăng xuất | #9 (A-04) | `POST /auth/logout` (thu hồi refresh token), `AuthProvider.jsx` | `auth.refresh.test.js`, `auth.cookie.test.js`; `auth.session.test.jsx` | Đạt | Không có. |
| RA-05 | §3.1 | Quản lý hồ sơ cá nhân | #11 (A-06) · PR #80 | `GET /users/me` (`backend/src/modules/user/user.routes.js`); trang `/profile` | `backend/tests/user.profile.test.js`; `auth.ui.test.jsx` | Một phần | Chỉ **xem** hồ sơ (email, role, trạng thái email); bảng `users` không có tên hay số điện thoại và không có endpoint cập nhật hồ sơ hay đổi mật khẩu khi đang đăng nhập. Quên mật khẩu (đặt lại bằng email) ở PR mở #133 (#109). Nhóm cần chốt "quản lý hồ sơ" gồm những gì rồi tạo Issue nếu cần sửa. |
| RA-06 | §3.1 | Lịch sử đặt vé của Customer | #117 (A-11) · PR mở #147 (`feat/A-11-booking-history-v2`) | Backend `GET /bookings/me` đã có trên `main` (C-08, #129; OpenAPI `/api/v1/bookings/me`). Giao diện `frontend/src/features/account/` chỉ nằm trong PR mở #147, chưa vào `main` | Test của #147 (vitest, kiểm tra hợp đồng với OpenAPI). Chưa chạy trình duyệt với API C-08 thật | Chưa có (trên `main`) | Chờ #147 được review và merge; sau đó chạy lại giao diện với API thật (cùng D-10) rồi mới nâng trạng thái. |
| RA-07 | §7.1 | Access token JWT 15 phút, lưu trong bộ nhớ, kiểm tra `iss`/`aud`/`exp` | #9 (A-04) · PR #74 | `backend/src/config/auth.js` (`ACCESS_TOKEN_TTL_SECONDS = 900`), `auth.service.js` (jose), `backend/src/middleware/auth.middleware.js`; token giữ trong state React ở `AuthProvider.jsx` | `auth.service.test.js`, `auth.security.test.js` | Đạt | Sau khi tải lại trang phiên chưa tự khôi phục trên `main`; PR #124 (đã merge sau mốc đo) xử lý việc này. |
| RA-08 | §7.1 | Refresh token dạng cookie `HttpOnly`, `SameSite=Strict`, `Path` giới hạn, xoay vòng, phát hiện dùng lại, kiểm tra Origin | #73 · PR #74, #89 | `backend/src/modules/auth/auth.cookie.js`, `auth.service.js`, middleware Origin | `auth.cookie.test.js`, `auth.refresh.test.js`, `auth.cors.test.js` | Một phần | Cờ `Secure` chỉ bật khi `FRONTEND_ORIGIN` là HTTPS (`auth.cookie.js`). Chưa kiểm tra trên staging HTTPS thật; Role D xác nhận. |
| RA-09 | §3.1, §7.1 | Kiểm tra role, quyền sở hữu dữ liệu, phạm vi rạp (IDOR) trên API cần bảo vệ | #12 (A-07) · PR #91; #13 (A-08) · PR #107; PR #113 (đã merge sau mốc đo) (S-05) | `auth.middleware.js` (đọc `staff_assignments` trong middleware), `adminOnly` trong `cinema.routes.js` | `a07.rbac-check.mjs`, `a07.scope-check.mjs`, `a07-d07.combined-check.mjs` (đạt trên PostgreSQL 17 ngày 2026-12-06, xem `docs/evidence/S-07/role-a-integration.txt`); `auth.security.test.js` | Đạt (phạm vi cụm rạp của Role A) | Quyền sở hữu dữ liệu đặt vé và vé thuộc Role C, D. Test IDOR rộng hơn nằm ở PR #113 (đã merge sau mốc đo). |
| RA-10 | §3.1 | Admin quản lý tài khoản và phân công Staff/Manager cho cụm rạp | #12 (A-07) · PR #91 | `backend/src/modules/user/admin-user.routes.js`, `frontend/src/features/admin/AdminUsersPage.jsx` | `backend/tests/admin-user.routes.test.js`, `AdminUsersPage.test.jsx`; `a07.rbac-check.mjs` trên PostgreSQL | Đạt | Không có. |
| RA-11 | §7.1 | CORS theo origin, CSRF phù hợp endpoint dùng cookie | #73 · PR #89 | `backend/src/middleware/` (`corsOptions`), `backend/src/modules/auth/` (`requireTrustedOrigin`) | `auth.cors.test.js` | Đạt | Rate limit thuộc D-09 (PR #98, Role D, đã merge vào `main` `ebeccc8`; chưa có test Role A chạy lại trên `main` mới). |

### Trường hợp lỗi của Flow 01, 02, 05 thuộc Role A

| ID | Trường hợp (đề bài) | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|
| RA-37 | Flow 01: trùng tên phòng trong cụm rạp; ghế trùng vị trí; dữ liệu không hợp lệ | `cinema.schema.js`, `cinema.service.js` (409 `RESOURCE_IN_USE`, 400) | `cinema.service.test.js` ("duplicate room names"), `cinema.test.js` ("duplicate seats", 409 khi xóa rạp còn phòng); `cinema.db-check.mjs` trên PostgreSQL | Đạt | Suất chiếu trùng thời gian thuộc Role B. |
| RA-38 | Flow 02: email trùng; mã xác thực sai, hết hạn hoặc dùng lại; sai mật khẩu | `auth.service.js` (23505 thành conflict), `auth.routes.js` | `auth.db-check.mjs` trên PostgreSQL: email trùng 409, mã hết hạn và mã dùng lại 400 `INVALID_CODE`, sai mật khẩu 401, refresh dùng lại 401 | Đạt (qua script tích hợp) | Các trường hợp này chưa có unit test chạy không cần DB; chỉ bị bắt khi chạy `npm run test:integration`. **Sắp đổi:** PR #132 (issue #110, chưa merge) theo quyết định ưu tiên bảo mật: đăng ký email trùng sẽ trả `202` giống email mới thay vì `409`; email đã xác thực nhận email thông báo, còn email chưa xác thực được **thay mật khẩu và vô hiệu mã cũ** khi gửi mã mới (tối đa 3 mã mỗi 15 phút mỗi email). Khi nhánh đó merge cần cập nhật dòng này và `auth.db-check.mjs`. |
| RA-39 | Flow 05 và §6: Manager/Staff chỉ truy cập dữ liệu trong cụm rạp được phân công | `auth.middleware.js`, `showtime.service.js` (`assertCinemaScope`), báo cáo; danh sách khán giả `ticket.checkin.service.js` (Role D) | `a07.scope-check.mjs`, `a07-d07.combined-check.mjs` đạt trên PostgreSQL; `report.test.js` (403 `FORBIDDEN_CINEMA_SCOPE`) | Đạt | Không có cho phần phân quyền. |

## 2. Cụm rạp, phòng, ghế (§3.2)

| ID | Mục | Yêu cầu | Issue / PR | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|---|
| RA-12 | §3.2 | Admin quản lý cụm rạp, phòng chiếu, sơ đồ ghế | #10 (A-05) · PR #72; #11 (A-06) · PR #80 | `backend/src/modules/cinema/*`; `frontend/src/features/cinema/AdminCinemaPages.jsx` | `backend/tests/cinema.test.js`, `cinema.service.test.js`; `frontend/src/features/cinema/cinema.ui.test.jsx`, `cinema.api.test.js` | Đạt | Thêm xác nhận trước khi xóa nằm ở PR #125 (đã merge sau mốc đo). |
| RA-13 | §3.2 | Ghế thường, VIP, ghế đôi theo cặp | #10 (A-05) · PR #72 | `cinema.schema.js` (`seatType` standard, vip, couple; kiểm tra `couplePairId` đúng cặp) | `cinema.test.js`, `cinema.service.test.js` | Đạt | Việc giữ và bán ghế đôi nguyên tử thuộc Role C (C-04, C-05). |
| RA-14 | §3.2 | Khách xem danh sách cụm rạp và chuyển sang phim theo rạp | #114 (A-10) · PR #116 | `frontend/src/features/cinema/CinemaListPage.jsx`, `GET /api/v1/cinemas` | `CinemaListPage.test.jsx`; evidence `docs/evidence/A-10/` (Chrome thật, 360/768/1280) | Một phần | Issue #114 còn mở chờ nghiệm thu tích hợp. Lọc phim theo rạp có hai lỗi của Role B (Issue #115). |

## 3. Frontend theo yêu cầu kỹ thuật (§6, §7.4)

| ID | Mục | Yêu cầu | Issue / PR | Bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|---|
| RA-15 | §6 | React 19, Vite, JSX, ES Modules | A-02 | `frontend/package.json`: react `^19.2.7`, vite `^8` | Đạt | Không có. |
| RA-16 | §6 | React Router 8 Data Router | #118 (A-12) | `react-router ^8.0.0`, `createBrowserRouter` trong `frontend/src/app/router.jsx` | Một phần | Trên `main` chưa có `loader`/`action`; PR #125 (đã merge sau mốc đo) thêm loader đầu tiên cho `/cinemas`. Đánh giá thêm tuyến khác. |
| RA-17 | §6 | TanStack Query 5 | A-06 | `@tanstack/react-query ^5.0.0` | Đạt | Rà key và invalidation: PR #125 (đã merge sau mốc đo) xử lý cụm rạp, các cache ngoài cụm rạp chưa rà. |
| RA-18 | §6, §7.4 | react-hook-form và Zod, lỗi hiển thị cạnh trường | #118 (A-12) | `react-hook-form ^7.92.0`, `zod ^4.6.7`; dùng ở `AuthPages.jsx` và `AdminCinemaPages.jsx` | Một phần | Form giá, phim, suất chiếu của Role B dùng form thủ công; các form này chưa chuyển. PR #125 (đã merge sau mốc đo) thêm test so khớp schema frontend và backend. |
| RA-19 | §6 | Tailwind CSS 4, shadcn/ui | A-02 | `tailwindcss ^4.0.0`, `frontend/components.json`, `frontend/src/components/ui/` | Đạt | Không có. |
| RA-20 | §6 | Giao diện chính là React SPA render ở client, không dùng framework full-stack | #118 (A-12) | `frontend/src/main.jsx` dùng `createRoot`; không có Next.js | Đạt | Trang chia sẻ phim phía máy chủ (PR #125 (đã merge sau mốc đo)) là entry riêng ở backend, SPA vẫn CSR. |
| RA-21 | §6 | Frontend không truy cập PostgreSQL trực tiếp | A-06 | Tìm trong `frontend/src` không thấy import `pg` hay `knex` | Đạt | Không có. |
| RA-22 | §7.4 | Kiểm tra giao diện ở 360, 768, 1280 px; label, lỗi cạnh trường, loading/error | #14 (A-09), #114 (A-10) | `docs/evidence/A-09/` (admin ở ba độ rộng), `docs/evidence/A-10/` | Một phần | Trang Auth và admin khác ngoài `docs/evidence/A-09` được kiểm tra trong PR #125 (đã merge sau mốc đo) (`docs/evidence/A-12/`). Chưa đo contrast WCAG AA và chưa kiểm tra trình đọc màn hình. |
| RA-23 | §7.4 | Xác nhận trước thao tác không thể hoàn tác | #118 (A-12) | Trên `main`, xóa rạp/phòng có hộp xác nhận; thay sơ đồ ghế đã có chưa có | Một phần | PR #125 (đã merge sau mốc đo) bổ sung; chuyển trạng thái suất chiếu và soát vé (Role B, D) chưa có xác nhận. |
| RA-24 | §6 | Context, useReducer và Flux cho luồng Booking | #118 (A-12) | C-07 (#105) đã merge: `BookingFlowPage.jsx` dùng `useReducer`; `AuthProvider.jsx` dùng Context cho Auth. Máy trạng thái đề xuất ở `docs/frontend-architecture.md` (#125, đã merge) | Test của #105 (`booking.ui.test.jsx`). Role A chưa tự chạy lại | Một phần | Reducer nằm trong trang Booking, chưa có Context dùng chung cho cả luồng Booking và chưa có kiểm tra đối chiếu với máy trạng thái đề xuất. |

## 4. Kiểm thử (§7.2) cho các module Role A

| ID | Yêu cầu | Bằng chứng trên `b0d033c` | Trạng thái | Việc còn lại |
|---|---|---|---|---|
| RA-25 | Tối thiểu 2 unit test mỗi module | Auth: 8 file test (`backend/tests/auth.*.test.js`); Cinema: `cinema.test.js`, `cinema.service.test.js`; User: `user.profile.test.js`, `admin-user.routes.test.js` | Đạt | Không có. |
| RA-26 | Component test bằng React Testing Library, tối thiểu 2 component | `CinemaListPage.test.jsx`, `AdminUsersPage.test.jsx`, `design-system.test.jsx`, `dialog.test.jsx`, `auth.ui.test.jsx` | Đạt | Không có. |
| RA-27 | Độ bao phủ phần API tối thiểu 60%; ghi kết quả thật | Chạy `npm run test:coverage` (backend, 302 test): `src/modules/auth` Stmts 79.36 · Branch 68.96; `src/modules/cinema` 66.9 · 62.12; `src/modules/user` 72.81 · 41.23; `src/middleware` 87.82 · 81.94. **Toàn backend: Stmts 54.99 · Branch 46.07 · Funcs 55.73 · Lines 56.46**. Log: `docs/evidence/S-07/backend-coverage.txt`. Cách tính: `npm run test:coverage` đo mọi file `src/**/*.js` trừ `src/server.js` | Một phần | Các module Role A đạt ngưỡng về Statements (riêng nhánh của `user` thấp, 41.23%) nhưng **toàn backend dưới 60%**; cần cả nhóm bổ sung test (chủ yếu module của Role C và D) hoặc xác nhận cách tính với giảng viên. **Chưa rõ phạm vi của "60%":** đề ghi "phần `services/api` tối thiểu 60%" (`requirements.md` dòng 168), repo không có thư mục tên đó, và chưa ai chốt đó là toàn backend, riêng lớp API hay từng module. Tài liệu này không tự chọn cách hiểu thuận lợi: báo cả số từng module lẫn toàn backend; cách tính để nhóm chốt với giảng viên. |
| RA-28 | Bảng kiểm thử bảo mật JWT, refresh, RBAC, IDOR, XSS, CORS, CSRF | Xem `docs/testing.md`; phần Auth: `auth.security.test.js`, `auth.cookie.test.js`, `auth.cors.test.js` | Một phần | `a08.security-check.mjs` (rò rỉ bí mật, injection, stored XSS) và `a07.*` (scope giả mạo, role bị thu hồi) đạt trên PostgreSQL. IDOR rộng hơn chờ PR #113 (đã merge sau mốc đo); rate limit thuộc D-09 (#98 đã merge, Role A chưa chạy lại trên `main` mới); XSS trang chia sẻ phim ở PR #125 (đã merge sau mốc đo); chưa có báo cáo tổng hợp (RA-35). |
| RA-40 | Bundle ban đầu tối đa 250 KB gzip (đề bài §7) | Build `main` `b0d033c`: `index.html` nạp 6 file JS và 1 file CSS, tổng **147,808 byte gzip (144.3 KiB)**; chunk chính 345.55 kB (107.59 kB gzip). Đo bằng `gzip -c` trên `frontend/dist` | Đạt | Chỉ tính phần tải ban đầu; các chunk tải lười không tính. |
| RA-41 | Lighthouse Performance desktop trang chủ từ 80 (đề bài §7) | `docs/evidence/S-07/lighthouse-README.md` và báo cáo JSON: đo 3 lần trên `main` `b0d033c`, Performance 100, 100, 100 (FCP 0.2 đến 0.3 s, TBT 10 ms); Accessibility 97; SEO 92 | Chạy bằng Lighthouse 13.6.0 trên `vite preview` cục bộ | Đạt (Performance, do tác giả đo cục bộ) | Chưa đo trên staging hay môi trường chấm điểm. Phát hiện lỗi tương phản của nút "Đặt Vé" (Accessibility 97), đã sửa ở PR #137 (A-14, đã merge sau mốc đo). |
| RA-29 | Playwright cho các luồng nghiệp vụ chính | Playwright không nằm trong dependency của repo; luồng E2E thuộc D-10 (PR mở #99) | Chưa có | Role D. Các lần chạy Chrome thật của Role A dùng script ngoài repo (xem evidence A-10, PR #124 (đã merge sau mốc đo), #125). |

## 4b. Hạng mục Role A trong tài liệu phân chia role (nguồn: tab "PHÂN CHIA ROLE", Role A mục A đến D)

| ID | Yêu cầu | Mã nguồn | Test / bằng chứng | Trạng thái | Việc còn lại |
|---|---|---|---|---|---|
| RA-30 | Bảng User, RefreshSession, Cinema, Room, Seat, StaffAssignment | `backend/db/migrations/20261111000100_auth_cinema.cjs`, `20261117000100_auth_sessions_verification_assignments.cjs`, `20261123000100_seat_couple_pairs.cjs`; ERD trong `docs/database.md` | Test backend dùng các bảng này; migration chạy được ở bằng chứng A-10 (PostgreSQL 17) | Đạt | Không có. |
| RA-31 | Component dùng chung: Button, Input, Select, Dialog, Card, Table, Form | `frontend/src/components/ui/{button,input,select,dialog,card,table,form}.jsx` (kèm label, badge, textarea) | `design-system.test.jsx`, `dialog.test.jsx` (đạt trong lần chạy 170/170) | Đạt | Component Form dùng react-hook-form ở trang Auth và Cinema; form của Role B xem RA-18. |
| RA-32 | Trang UI Showcase hiển thị component mẫu | `frontend/src/features/showcase/UiShowcase.jsx`, route `/ui-showcase` trong `router.jsx` | `layouts.test.js` kiểm tra route; ảnh ở `docs/design-system.md` §6 (chụp ở commit cũ) | Một phần | Chưa có test riêng cho nội dung trang; ảnh 360/768/1280 chưa chụp lại trên `main` hiện tại. |
| RA-33 | Protected Routes và điều hướng theo quyền | `frontend/src/features/auth/ProtectedRoute.jsx`, `router.jsx` (`roles` cho `/profile`, khu admin) | `auth.session.test.jsx`, `router.integration.test.jsx` | Đạt | Phục hồi phiên sau khi tải lại trang nằm ở PR #124 (đã merge sau mốc đo). |
| RA-34 | Tài liệu OpenAPI cho module Auth, Cinema, User | `docs/openapi.yaml`: 14 đường dẫn của Role A (`/auth/*`, `/users/me`, `/admin/users*`, `/cinemas*`, `/rooms*`) | Chưa có kiểm tra tự động so khớp OpenAPI với code | Một phần | Cần một bước kiểm tra (ví dụ test hợp đồng) để chắc OpenAPI không lệch code. `GET /bookings/me` đã có schema trong OpenAPI từ C-08 (#129; xem RA-06). |
| RA-35 | Báo cáo bảo mật (lộ trình ngày 21 đến 24: "Auth Tests, Security Report") | Chưa có tài liệu riêng; bảng kiểm thử bảo mật nằm trong `docs/testing.md` | `auth.security.test.js`, `auth.cookie.test.js`, `auth.cors.test.js` | Một phần | Bản nháp `docs/security-report-auth.md` đã vào `main` qua PR #138 (A-15, sau mốc đo): liệt kê cơ chế, bằng chứng, 9 phát hiện (gồm dò email qua `409`, thời gian đăng nhập, brute force mã 6 chữ số) và phần chưa kiểm tra. Cần cập nhật sau khi #113, #132, #133 merge và có người kiểm chứng độc lập. |
| RA-36 | Kiểm thử IDOR theo phạm vi cụm rạp | `auth.middleware.js` (đọc `staff_assignments`) | `a07.rbac-check.mjs`, `a07.scope-check.mjs` đạt trên PostgreSQL; test rộng hơn ở PR #113 (đã merge sau mốc đo) | Đạt (phạm vi cụm rạp) | Cùng việc còn lại như RA-09. |

## 5. Phát hiện cho ma trận chung (ngoài phạm vi sửa của Role A)
1. **Coverage toàn backend 54.99% < 60%** (RA-27), theo cách đo hiện tại của `npm run test:coverage`. Ở B-09 (`b99d852`) là 60.36%; phần tăng thêm từ sau đó chưa đủ test. Phạm vi áp dụng của "60%" (toàn backend, riêng lớp API hay từng module) chưa được chốt; số liệu giữ nguyên, cần cả nhóm xác nhận với giảng viên.
2. **`recharts` không có trong `frontend/package.json`**, trong khi §6 yêu cầu Recharts. Tài liệu phân chia role không liệt kê Recharts trong công nghệ giao diện. Role B kiểm tra phần báo cáo đang dùng thư viện biểu đồ nào và xin xác nhận giảng viên nếu khác.
3. **`docs/requirements.md` §9 đã lỗi thời**: A-07 (#91), C-03 đến C-06 (#95, #102, #103, #104), D-07 (#88), D-08 (#97) đã merge nhưng nằm ở mục "PR đang mở", và ghi `booking.routes.js` còn là stub 501 (đã không đúng). **Đã sửa trong PR này** theo trạng thái PR trên GitHub ngày 2026-12-06; D-09 (#98) và bản sửa hợp đồng Ticket (#126) đã merge vào `main` `ebeccc8`; D-10 (#99) vẫn là PR mở; C-07 (#105) đã merge sau đó. Role C và D nên rà lại mô tả chi tiết của phần mình.
4. **Backend `GET /bookings/me` đã có trên `main`** (C-08, #129). Giao diện lịch sử đặt vé (RA-06) còn ở PR mở #147; luồng 2 chưa chạy được đầu cuối trên `main` cho đến khi #147 merge và được chạy với API thật.
5. **Đăng ký và xác thực email phụ thuộc SMTP** (RA-01, RA-02); luồng 2 cần Mailpit hoạt động.
6. **Lighthouse (RA-41)** đã đo lại ngày 2026-12-06: Performance 100 (đạt mục tiêu 80), nhưng Accessibility 97 vì nút "Đặt Vé" thiếu tương phản (nguyên nhân là quy tắc `a { color: inherit }` ngoài layer trong `globals.css`; sửa ở PR #137, đã merge sau mốc đo). Role B cần biết vì bản đo B-08 ghi Accessibility 100.
7. **Lệch giữa các tài liệu của nhóm** (cần Role C, Role B xác nhận): tab "Booking & Payment Flow" từng ghi trạng thái đơn là `confirm` còn OpenAPI dùng `confirmed` (**đã sửa thành `confirmed` trong Google Docs ngày 2026-12-06**), và còn liệt kê trạng thái thanh toán `pending/succeeded/failed` còn OpenAPI có thêm `refunded`; tài liệu phân chia role ghi kế hoạch 24 ngày còn `docs/roles.md` ghi 28 ngày.

## 6. Việc cần có Issue riêng (chưa tạo)
- Quyết định phạm vi "quản lý hồ sơ" (RA-05).
- Chuyển các form của Role B sang react-hook-form và Zod (RA-18), định dạng ngày và tiền còn trùng lặp ở các file của Role B, C, D (xem `docs/frontend-architecture.md`).
- Bổ sung test để toàn backend đạt 60% (RA-27).
- Rà Recharts và Playwright so với §6 (RA-29, mục 5.2).
- Viết báo cáo bảo mật cho module Auth (RA-35) và kiểm tra tự động OpenAPI so với code (RA-34).
- Đo contrast WCAG AA và kiểm tra trình đọc màn hình (RA-22).
