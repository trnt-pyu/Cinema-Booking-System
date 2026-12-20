# Audit ADR, README và bàn giao — 2026-12-20

| Mục | Kỳ vọng | Thực tế file:dòng | Trạng thái | Action |
|---|---|---|---|---|
| ADR | Ghi quyết định và phân biệt lịch sử | `docs/decisions.md:25-41`, `:315-317` | Một phần | Tình trạng cũ là lịch sử; chưa kiểm đủ mọi quyết định đã thay đổi. |
| README root | Compose và setup | `README.md:15-21`, `:31-35` | Khớp cấu hình mô tả | Chưa chạy Compose lần này. |
| Service/module README | Tài liệu từng service/module | `docs/d13-requirements-traceability.md` mục 3.5; các thư mục `docs/services` và `backend/src/modules` có README | Một phần | Chưa kiểm từng endpoint, bảng và lệnh test trong từng README. |
| Env examples | Hướng dẫn cấu hình mà không công bố secret | `README.md:45`, `:175-195`; `.env.example`, `backend/.env.example`, `frontend/.env.example` tồn tại | Một phần | Chỉ kiểm sự tồn tại, chưa đọc nội dung file môi trường. |
| Tài khoản demo | Hướng dẫn theo role không chứa mật khẩu | `README.md:175-195` | Khớp hướng dẫn | Chưa cấp hoặc đăng nhập tài khoản. |
| Health, rollback, redeploy | Có hướng dẫn và bằng chứng runtime | `README.md:26-31`, `docs/evidence/D-08/role-b-review/cloud-final/README.md:47` | Một phần | Rollback/restore thực tế chưa xác minh; staging HTTPS/Swagger – owner D. |
| PDF/video/13 tab | Đầu ra S06 và xác nhận nhóm | `docs/traceability-role-a.md:184-188` | Chưa có/chưa xác minh | PDF/video và sign-off – owner cả nhóm; quyền/nội dung 13 tab – owner tương ứng. |
| PR body/title | Đồng bộ theo review | Review `rvD8_180.txt` yêu cầu title toàn hệ thống | Chưa xác minh | Không sửa PR body vì yêu cầu không dùng gh, chỉ sửa file worktree. |

## Defect ứng viên

Chưa xác nhận defect code. Các kết quả đọc tài liệu không chứng minh deployment thực tế hoặc sự đầy đủ của từng README.


## Bổ sung kiểm tra example và runbook

- Đã đọc **chỉ example**: `.env.example:2-28`, `backend/.env.example:1-43`, `frontend/.env.example:1-3`. Root có tên DB, port, Auth, internal key/HMAC và D12 key; backend bổ sung SMTP, service URL và Auth; frontend chỉ có `VITE_API_BASE_URL`, `API_PROXY_TARGET`. Tên biến không chứng minh giá trị thực hay cấu hình release. Không công bố credential.
- Đã bổ sung [backend README](../../../../backend/README.md) và [frontend README](../../../../frontend/README.md); service docs đã có tại [docs/services](../../../services/). Không có thư mục `services/` ở gốc. Không kiểm đủ tất cả README module.
- [README](../../../../README.md) dòng 25–33 nêu Core health/readiness, Payment readiness, Notification readiness nội bộ; [deployment](../../../deployment.md) dòng 159–161 nêu redeploy và rollback, bảo toàn DB; chưa chạy hoặc diễn tập – owner D.
- [Preview](https://cinema-booking-staging.onrender.com/) và [Swagger](https://cinema-booking-staging.onrender.com/docs/) có trong `README.md:107-110`; `docs/deployment.md:19,155` giới hạn Preview và ghi mốc lịch sử. Live HTTPS, full cloud, các URL release và rollback thực tế: chưa có/chưa xác minh – owner D.
