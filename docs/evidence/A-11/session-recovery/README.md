# A-11 / #111 – Bằng chứng khôi phục phiên sau khi tải lại trang

**Base:** `main` `92900f6` | **Commit code:** `9780349` | **Ngày chạy:** 2026-12-06
**Môi trường:** Linux, Node.js, PostgreSQL 17 (Docker, tạm), backend Express và Vite dev server chạy local, Chrome headless (Playwright). Frontend và API cùng origin `http://localhost:5173` qua proxy của Vite. Chưa chạy trên staging hay Render, chưa chạy trên HTTPS (cookie `Secure`).

## 1. Kết quả chạy

| Hạng mục | Lệnh | Kết quả | Log |
| --- | --- | --- | --- |
| Frontend lint | `npm run lint` | Exit 0 | – |
| Frontend unit/component | `npx vitest run` | 165/165 (26 file; thêm 11 test so với 154) trên `main` `92900f6`; chạy lại ngày 2026-12-06 trên `main` `b0d033c` cộng mã này: 181/181 (27 file; thêm 11 test so với 170) | – |
| Frontend build | `npm run build` | Thành công, chunk chính 346.75 kB (107.94 kB gzip), so với 345.67 kB ở `main` | – |
| Chạy thật với backend và DB | Playwright, 20 kiểm tra | 20/20 đạt | [e2e-log.txt](e2e-log.txt) |

Ghi chú: bản đầu của `AuthProvider.jsx` import `zod` ở chunk tải sớm, làm chunk chính tăng 88 kB (434.28 kB). Đã thay bằng regex UUID, chunk quay về 346.75 kB.

## 2. Đối chiếu #111

| Tiêu chí | Bằng chứng | Trạng thái |
| --- | --- | --- |
| Tải lại trang khi cookie còn hạn vẫn giữ đăng nhập | e2e: reload `/profile` vẫn ở `/profile`, hiện email; đúng 1 `/auth/refresh` trả 200 | Có |
| Cookie hết hạn hoặc bị thu hồi thì về Guest, không lặp request | e2e: xóa cookie rồi reload → `/login`, đúng 1 refresh bị từ chối (400), không thử lại sau 3,5 giây; UUID bị xóa | Có |
| Nhiều tab không làm hỏng chuỗi xoay vòng refresh | e2e: hai tab cùng UUID reload đồng thời, cả hai refresh 200; reload tiếp vẫn 200 | Có (Chrome có Web Locks; trình duyệt không có Web Locks chưa chạy) |
| Có test frontend | `auth.restore.test.jsx`, 11 test; Codex đã làm kiểm tra độ nhạy (tắt bước xóa UUID khi khôi phục lỗi thì 2 test fail) | Có |

Kiểm tra thêm: `sessionStorage` chỉ có khóa `cinema.session-user-id` (UUID), `localStorage` rỗng, không có chuỗi giống JWT trong bất kỳ kho nào; tab mới mở là Guest, không gửi refresh; đăng xuất xóa UUID; sau đăng xuất reload không gửi refresh; Guest duyệt `/movies` không gửi refresh; không có lỗi console bất thường.

## 3. Ảnh

| Màn hình | Ảnh |
| --- | --- |
| `/profile` sau khi tải lại, phiên được khôi phục | [ảnh](profile-after-reload.png) |
| Sau khi cookie hết hạn, trang được bảo vệ chuyển về `/login` | [ảnh](login-after-expired.png) |

## 4. Quyết định thiết kế

`POST /auth/refresh` bắt buộc header `X-Session-User` (UUID tài khoản), nên sau khi tải lại client phải biết UUID. UUID (không phải thông tin xác thực) được lưu trong `sessionStorage` của tab. Hệ quả: chỉ tải lại trong cùng tab mới khôi phục phiên; tab mới mở bắt đầu là Guest. Token không bao giờ được lưu vào bộ nhớ trình duyệt.

## 5. Giới hạn

- Chỉ chạy local, HTTP, Chrome headless. Chưa kiểm tra trên staging, Render, HTTPS, Firefox hay Safari.
- Chưa kiểm tra khi trình duyệt không hỗ trợ Web Locks.
- Khi khôi phục thất bại vì lỗi mạng hoặc 5xx (không chỉ 401), UUID cũng bị xóa và người dùng phải đăng nhập lại; không thử lại tự động theo đúng yêu cầu "không lặp request".
- Nếu `/users/me` lỗi sau khi refresh thành công, cookie đã xoay vòng nhưng ứng dụng về Guest; đăng nhập lại là đủ.
- Chưa kiểm tra bằng trình đọc màn hình. Màn hình "Đang khôi phục phiên đăng nhập..." chỉ được kiểm tra bằng test, chưa chụp ảnh.
