# Danh sách đầu ra #48 (S-06): phần Role A và liên kết (2026-12-18)

Bổ sung theo review Role D. Đây là danh sách đối chiếu, **không phải nghiệm thu**: #48 vẫn mở, và nhiều đầu ra (PDF, video, URL cloud) thuộc cả nhóm. Mình không tự công nhận mục chưa có. Cột trạng thái chỉ ghi những gì mình đã kiểm tra trong cây mã này (`main` `8d57521` cộng nhánh này).

| Đầu ra / việc của #48 | Owner | Trạng thái (Role A) | Bằng chứng hoặc ghi chú |
| --- | --- | --- | --- |
| README feature frontend (Auth, Account, Tickets) | A | Có | `frontend/src/features/{auth,account,tickets}/README.md` |
| README các module backend, service | nhóm | Có file; Role A chưa rà nội dung từng file | `backend/src/modules/*/README.md`, `docs/services/*/README.md` |
| README gốc: cài đặt, ENV, `docker compose up`, tài khoản demo | nhóm | Chưa rà | cần kiểm tra bởi owner D13/B12; tài khoản demo phải qua kênh an toàn, không commit |
| Tài liệu kiến trúc frontend (route, provider, state) | A | Đã thêm ghi chú cập nhật, chưa viết lại toàn bộ | `docs/frontend-architecture.md` (ghi chú đầu tài liệu) và [frontend-architecture-check.md](frontend-architecture-check.md); các mục khác (số dòng, mục 7) vẫn là ảnh chụp cũ |
| Tóm tắt đóng góp Role A | A | Một phần | [contribution-summary.md](contribution-summary.md): chỉ gồm commit có khóa A-xx trong subject, **chưa đủ** lịch sử PR; tab 11 cần tổng hợp theo PR trên GitHub |
| Bảo mật, coverage, hiệu năng (phần Role A) | A | Có, chờ review | PR #183 (S-05), PR #182 (S-03), PR #184 (S-04) |
| Báo cáo PDF từ Google Docs (tab 00 đến 12) | cả nhóm | Chưa có | |
| Video demo ≤ 15 phút, 5 luồng | cả nhóm | Chưa có | D10 có E2E 5 luồng trên Compose (post-merge run 49825951125), nhưng không phải video |
| URL public SPA, Swagger UI, 3 service, health | D | Chưa xác minh | CI hậu merge không chứng minh bản triển khai cloud |
| Docker Compose và database được nghiệm thu | D | Liên kết | job compose và restricted-compose trong CI và D13 |
| Hình giao diện desktop và mobile | cả nhóm | Một phần | ảnh responsive A-09, A-11 (nhánh #179), B-11 |
| Quyền repository cho giảng viên, lịch sử PR của mọi thành viên | D (chủ repo) | Chưa xác minh | |
| Không commit secrets | cả nhóm | Role A quét log mình thêm vào, không thấy; chưa quét toàn repo | |
| Bài học kinh nghiệm, tab 11 và 12, kịch bản video | cả nhóm | Chưa có | |
| Xác nhận hoàn thành của cả nhóm | cả nhóm | Chưa | |

**Việc tiếp theo, ngoài khả năng Role A:** các mục "Chưa có" và "Chưa xác minh" cần đúng owner; mình sẽ không tạo thay hay đánh dấu hoàn thành.
