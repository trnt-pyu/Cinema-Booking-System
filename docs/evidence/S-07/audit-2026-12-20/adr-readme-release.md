# Audit ADR, README và bàn giao — 2026-12-20

| Mục | Kỳ vọng | Thực tế file:dòng | Trạng thái | Action |
|---|---|---|---|---|
| ADR | Ghi quyết định và phân biệt lịch sử | `docs/decisions.md:25-41`, `:315-317` | Một phần | Tình trạng cũ là lịch sử; chưa kiểm đủ mọi quyết định đã thay đổi. |
| README root | Compose và setup | `README.md:15-21`, `:31-35` | Khớp cấu hình mô tả | Chưa chạy Compose lần này. |
| Service/module README | Tài liệu từng service/module | `docs/d13-requirements-traceability.md` mục 3.5; các thư mục `docs/services` và `backend/src/modules` có README | Một phần | Xem kiểm kê từng module bên dưới; chưa kiểm đầy đủ status, DTO, quyền và kết quả test. |
| Env examples | Hướng dẫn cấu hình mà không công bố secret | `README.md:45`, `:175-195`; `.env.example`, `backend/.env.example`, `frontend/.env.example` tồn tại | Một phần | Đã đọc nội dung các file example nêu dưới; cấu hình runtime chưa xác minh. |
| Tài khoản demo | Hướng dẫn theo role không chứa mật khẩu | `README.md:175-195` | Khớp hướng dẫn | Chưa cấp hoặc đăng nhập tài khoản. |
| Health, rollback, redeploy | Có hướng dẫn và bằng chứng runtime | `README.md:26-31`, `docs/evidence/D-08/role-b-review/cloud-final/README.md:47` | Một phần | Rollback/restore thực tế chưa xác minh; staging HTTPS/Swagger – owner D. |
| PDF/video | Đầu ra S06 và xác nhận nhóm | `docs/traceability-role-a.md:186-190` | Chưa có/chưa xác minh | PDF chưa có – owner B; video chưa có – owner D; sign-off chưa xác minh – cả nhóm. |

## Defect ứng viên

Chưa xác nhận defect code. Các kết quả đọc tài liệu không chứng minh deployment thực tế hoặc sự đầy đủ của từng README.


## Bổ sung kiểm tra example và runbook

- Đã đọc **chỉ example**: `.env.example:2-28`, `backend/.env.example:1-43`, `frontend/.env.example:1-3`. Root có tên DB, port, Auth, internal key/HMAC và D12 key; backend bổ sung SMTP, service URL và Auth; frontend chỉ có `VITE_API_BASE_URL`, `API_PROXY_TARGET`. Tên biến không chứng minh giá trị thực hay cấu hình release. Không công bố credential.
- Đã bổ sung [backend README](../../../../backend/README.md) và [frontend README](../../../../frontend/README.md); service docs đã có tại [docs/services](../../../services/). Không có thư mục `services/` ở gốc. Danh sách và phạm vi rà tĩnh từng README ở dưới.
- [README](../../../../README.md) dòng 25–33 nêu Core health/readiness, Payment readiness, Notification readiness nội bộ; [deployment](../../../deployment.md) dòng 159–161 nêu redeploy và rollback, bảo toàn DB; chưa chạy hoặc diễn tập – owner D.
- [Preview](https://cinema-booking-staging.onrender.com/) và [Swagger](https://cinema-booking-staging.onrender.com/docs/) có trong `README.md:107-110`; `docs/deployment.md:19,155` giới hạn Preview và ghi mốc lịch sử. Live HTTPS, full cloud, các URL release và rollback thực tế: chưa có/chưa xác minh – owner D.

## Rà tĩnh đại diện lịch sử — 2026-12-20

Phần này giữ kết quả lượt trước; xem kiểm kê mở rộng bên dưới cho trạng thái hiện tại.

- Đã đọc 12 README module: auth, booking, cinema, movie, notification, payment, product, report, share, showtime, ticket, user (mỗi file `backend/src/modules/<module>/README.md:1-9`) và ba README service Core, Payment, Notification (`docs/services/<service>/README.md:1-9`). Các file nêu endpoint, data boundary và cách kiểm; việc đọc không chứng minh tính đầy đủ hay kết quả test.
- Đối chiếu đại diện: Auth README dòng 5 với `backend/src/modules/auth/auth.routes.js:42-46,70-75` và `docs/openapi.yaml:369-605`; Report README dòng 5 với `backend/src/modules/report/report.routes.js:8-13` và `docs/openapi.yaml:1639,1708`. Method/path khớp các ví dụ này; status, payload và quyền thực tế từng endpoint còn lại chưa xác minh. B11 đã lập danh sách test tại `docs/evidence/B-11/README.md:28-45`, xem tiếp bảng trong tài liệu đó; không coi inventory là parity toàn bộ.
- Bảng đại diện: `docs/database.md:44-45` và `backend/db/migrations/20261214000100_s08_profile.cjs:1-4` cùng ghi `users.full_name`; `backend/db/migrations/20261214000200_s08_movie_archive.cjs:1-3` ghi `movies.archived_at`. Chưa xác minh toàn bộ cột, FK, index và ownership của users, cinema/room/seat, movie/showtime/price, booking/item/seat, payment/refund, ticket/check-in và notification; cần rà migrations và runtime DB.
- Lệnh: `backend/package.json:15-20` khai báo `test`, `test:d11`, `test:integration`; `backend/tests/auth.service.test.js`, `backend/tests/report.test.js`, `backend/tests/movie.test.js` và `backend/tests/integration/b10.catalog-report-check.mjs` tồn tại. Chưa chạy các lệnh hoặc xác minh mọi test được README liệt kê.
- ADR: `docs/decisions.md:23-43,309-319` đánh dấu trạng thái lịch sử, gồm ADR-016, ADR-017, origin và D13. `backend/src/modules/auth/auth.routes.js:43-46` cho thấy middleware Origin ở login/refresh/logout; chưa xác minh đầy đủ rollout, bảo mật runtime và từng quyết định ADR-001–017. Không biến trạng thái review lịch sử thành trạng thái hiện tại.

## Kiểm kê module — HEAD 3b3f451

Đếm operation khai báo router (mỗi HTTP method một operation; không gồm health; loop Payment = 2, Notification = 5; route chain PUT/PATCH = 2). Không cộng số này thành số endpoint hệ thống: mount, middleware và route chia sẻ có thể khác. Số bảng là số tên bảng được README nêu rõ theo boundary (kể cả bảng đọc chung; không tính mô tả nhóm không nêu tên), không phải toàn bộ bảng truy vấn. Số file test là tên bắt đầu `<module>.` hoặc `<module>-` trong backend/tests, gồm test và integration `-check.mjs`; không đếm shared tests, không phải số test case hay kết quả chạy. README từng module dòng 1–9. Các nhận xét chỉ về tên/method, chưa xác minh status, DTO, quyền hoặc runtime.

| Module | Endpoint | Bảng README | File test theo tên | Chứng cứ router (backend/src/modules/) | Đối chiếu và action |
|---|---:|---:|---:|---|---|
| auth | 7 | 4 | 26 | auth/auth.routes.js:42-46,74-75 | Khớp 7 route liệt kê; đối chiếu đầy đủ contract và test trên release — #123. |
| booking | 10 | 4 | 14 | booking/booking.routes.js:30-75; payment-confirmation.routes.js:15-25 | 10 khai báo, xem 2 callback nội bộ; products thuộc booking router; đối chiếu đầy đủ contract và test trên release — #123. |
| cinema | 13 | 3 | 3 | cinema/cinema.routes.js:20-33 | Đã sửa trong PR này tại `backend/src/modules/cinema/README.md:5`; đối chiếu đầy đủ contract và test trên release — #123. |
| movie | 6 | 1 | 2 | movie/movie.routes.js:15-23 | Khớp 6 method/path; đối chiếu đầy đủ contract và test trên release — #123. |
| showtime | 9 | 2 | 2 | showtime/showtime.routes.js:18-33 | Đã sửa trong PR này tại `backend/src/modules/showtime/README.md:5-7`; đối chiếu đầy đủ contract và test trên release — #123. |
| ticket | 6 | 4 | 11 | ticket/ticket.routes.js:46-55 | Khớp 6 route; đối chiếu đầy đủ contract và test trên release — #123. |
| payment | 6 | 3 | 10 | payment/payment.routes.js:20-26; payment.cancellation.routes.js:34-38; payment.history.routes.js:17; payment.refund.routes.js:9 | 6 operation: loop cancellation có 2; README nhóm state receipts; đối chiếu đầy đủ contract và test trên release — #123. |
| notification | 5 | 1 | 1 | notification/notification-contract.js; backend/src/notification-app.js:57-58 | 5 contract POST; health/readiness ngoài module; đối chiếu đầy đủ contract và test trên release — #123. |
| user | 7 | 3 | 2 | user/user.routes.js:25,54; admin-user.routes.js:27-70 | Đã sửa trong PR này tại `backend/src/modules/user/README.md:5-7`; đối chiếu đầy đủ contract và test trên release — #123. |
| product | 4 | 1 | 2 | product/product.routes.js:14-17 | 4 admin route; GET /products thuộc booking; đối chiếu đầy đủ contract và test trên release — #123. |
| report | 2 | 7 | 1 | report/report.routes.js:12-13 | 2 route; bảng đọc liên module; đối chiếu đầy đủ contract và test trên release — #123. |
| share | 1 | 0 | 2 | share/share.routes.js:22 | 1 HTML SSR, không phải REST JSON; đối chiếu đầy đủ contract và test trên release — #123. |

Các số test này có phạm vi tên file hẹp: notification còn D09/D11 và integration, user còn admin-user; report/share đọc dữ liệu module khác. Các test tồn tại không chứng minh đã chạy. Service README Core/Payment/Notification: `docs/services/core/README.md:1-9`, `docs/services/payment/README.md:1-9`, `docs/services/notification/README.md:1-9`; health, readiness và quyền DB thực tế chưa kiểm. Đã sửa trong PR này: user/showtime/cinema như bảng; `backend/src/modules/booking/README.md:5` làm rõ prefix callback, `backend/src/modules/payment/README.md:5-7` dẫn OpenAPI và boundary. Router và test file được liệt kê trong bảng; không chứng nhận kết quả chạy hay parity toàn bộ DTO/status.

ADR-001–015 tại `docs/decisions.md:27-41` là quyết định nền; ADR-016/017 ở dòng 42–43 và phần lịch sử dòng 47–191 cần đọc cùng cập nhật dòng 309–319. Chưa xác minh độc lập từng ADR-001–015 trên runtime, các giới hạn còn lại: role/service DB grants, Origin, rollout Payment và hành vi deployment — D #123/#161. Không chuyển trạng thái lịch sử thành sign-off mới.
