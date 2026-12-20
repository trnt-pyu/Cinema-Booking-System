# Audit ADR, README và bàn giao — 2026-12-20

| Mục | Kỳ vọng | Thực tế file:dòng | Trạng thái | Action |
|---|---|---|---|---|
| ADR | Ghi quyết định và phân biệt lịch sử | `docs/decisions.md:25-41`, `:315-317` | Một phần | Tình trạng cũ là lịch sử; chưa kiểm đủ mọi quyết định đã thay đổi. |
| README root | Compose và setup | `README.md:15-21`, `:31-35` | Khớp cấu hình mô tả | Chưa chạy Compose lần này. |
| Service/module README | Tài liệu từng service/module | `docs/d13-requirements-traceability.md` mục 3.5; các thư mục `docs/services` và `backend/src/modules` có README | Một phần | Chưa kiểm từng endpoint, bảng và lệnh test trong từng README. |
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

## Rà tĩnh có phạm vi — 2026-12-20

- Đã đọc 12 README module: auth, booking, cinema, movie, notification, payment, product, report, share, showtime, ticket, user (mỗi file `backend/src/modules/<module>/README.md:1-9`) và ba README service Core, Payment, Notification (`docs/services/<service>/README.md:1-9`). Các file nêu endpoint, data boundary và cách kiểm; việc đọc không chứng minh tính đầy đủ hay kết quả test.
- Đối chiếu đại diện: Auth README dòng 5 với `backend/src/modules/auth/auth.routes.js:42-46,70-75` và `docs/openapi.yaml:369-605`; Report README dòng 5 với `backend/src/modules/report/report.routes.js:8-13` và `docs/openapi.yaml:1639,1708`. Method/path khớp các ví dụ này; status, payload và quyền thực tế từng endpoint còn lại chưa xác minh. B11 đã lập danh sách test tại `docs/evidence/B-11/README.md:28-45`, xem tiếp bảng trong tài liệu đó; không coi inventory là parity toàn bộ.
- Bảng đại diện: `docs/database.md:44-45` và `backend/db/migrations/20261214000100_s08_profile.cjs:1-4` cùng ghi `users.full_name`; `backend/db/migrations/20261214000200_s08_movie_archive.cjs:1-3` ghi `movies.archived_at`. Chưa xác minh toàn bộ cột, FK, index và ownership của users, cinema/room/seat, movie/showtime/price, booking/item/seat, payment/refund, ticket/check-in và notification; cần rà migrations và runtime DB.
- Lệnh: `backend/package.json:15-20` khai báo `test`, `test:d11`, `test:integration`; `backend/tests/auth.service.test.js`, `backend/tests/report.test.js`, `backend/tests/movie.test.js` và `backend/tests/integration/b10.catalog-report-check.mjs` tồn tại. Chưa chạy các lệnh hoặc xác minh mọi test được README liệt kê.
- ADR: `docs/decisions.md:23-43,309-319` đánh dấu trạng thái lịch sử, gồm ADR-016, ADR-017, origin và D13. `backend/src/modules/auth/auth.routes.js:43-46` cho thấy middleware Origin ở login/refresh/logout; chưa xác minh đầy đủ rollout, bảo mật runtime và từng quyết định ADR-001–017. Không biến trạng thái review lịch sử thành trạng thái hiện tại.
