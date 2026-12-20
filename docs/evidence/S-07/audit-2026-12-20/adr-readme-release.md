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
