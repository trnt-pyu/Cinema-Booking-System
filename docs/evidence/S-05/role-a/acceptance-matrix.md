# Ma trận nghiệm thu #47 (S-05), phần Role A và liên kết (2026-12-18)

Bổ sung theo review Role D. Đây là bản đối chiếu bằng chứng, **không phải nghiệm thu**: #47 vẫn mở và nhiều mục thuộc Role B, C, D. Mình đã đọc nội dung issue qua phản hồi review, chưa đối chiếu từng chữ với issue gốc. Run sau merge `8d57521`, đều `success`: [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988), [D13](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974), [E2E](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125). Số local của Role A ở [results.md](results.md) đo trên `3ba43d4`.

Cột trạng thái: **Role A đo** (có log trong thư mục này), **Liên kết** (bằng chứng của owner khác hoặc CI, chưa chạy lại), **Chưa có**.

| Nhóm | Hạng mục | Trạng thái | Bằng chứng |
| --- | --- | --- | --- |
| Bảo mật | 5 role, ma trận route và role | Role A đo (Auth, User, Cinema) | [auth-security-matrix.md](auth-security-matrix.md) |
| Bảo mật | JWT iss/aud/exp, refresh rotation, IDOR | Role A đo | cùng file trên |
| Bảo mật | Rate limit đăng nhập, CORS, kiểm tra origin cho cookie | Role A đo (unit, không phải tải phân tán) | cùng file trên |
| Bảo mật | Injection, XSS, DoS | Một phần: `a08.security-check.mjs` (XSS lưu trữ, injection trên PostgreSQL) | `backend-security-integration.txt` |
| Bảo mật | API key, HMAC, replay, Ed25519 giữa dịch vụ | Liên kết: D-09, D-12 | `d09-*.test.js`, `d09-replay-check.mjs`, job `database-role-isolation` |
| Bảo mật | HTTPS, no-store, secrets, correlation | Liên kết: D-09/D-13; HTTPS thật **chưa có** | job D13, staging smoke |
| Kiểm thử | ≥ 8 unit test mỗi module | Chưa đếm riêng theo module | số tổng: 1.342 test backend (CI) |
| Kiểm thử | Mỗi endpoint chính có ca thành công và lỗi | Một phần: Auth, User, Cinema (Role A) | `route-authorization-matrix.test.js` và test từng module |
| Kiểm thử | ≥ 2 component React Testing Library | Role A đo: 22 test cho Auth | [frontend-components.md](frontend-components.md) |
| Kiểm thử | Playwright 5 luồng nghiệp vụ trên Compose | Liên kết: D-10 | E2E run ở trên (`D10-E2E-01` đến `05`) |
| Kiểm thử | `npm audit` trong CI | Liên kết: job `audit` | CI run ở trên |
| Kiểm thử | Coverage services/API ≥ 60% | Role A đo: 76,50% lines (local); CI D13 chạy báo cáo riêng | [results.md](results.md), `coverage-services-api.txt` |
| Hiệu năng | API danh sách < 200 ms | Role A đo (local): p95 7,00 đến 9,59 ms, 5 rạp; ca tìm kiếm **trả 0 dòng** nên chỉ đo truy vấn rỗng | [results.md](results.md) |
| Hiệu năng | API trạng thái ghế < 100 ms | Chưa có (Role B, C) | |
| Hiệu năng | Index, EXPLAIN, N+1, pool, nén, `statement_timeout` | Chưa có bởi Role A | job `postgres-timeout` trong CI là bằng chứng cho `statement_timeout` |
| Hiệu năng | Bundle ban đầu ≤ 250 KB gzip | Role A đo (S-03, local): chunk chính 109,69 kB gzip | log `frontend-build-3ba43d4.txt` trong S-03/role-a (PR #182, chưa merge) |
| Hiệu năng | Lighthouse ≥ 80, CSR/SSR | Liên kết: job B11 Lighthouse trong CI | |
| Giao diện | Responsive 360/768/1280, desktop admin | Một phần: Booking History và Detail (PR #179, 60/60), Auth và Admin chụp trước #178 | [A-11 responsive](../../A-11/responsive/README.md) (trên nhánh #179) |
| Giao diện | Nhãn, bàn phím, focus, contrast AA | Một phần: contrast cho History, Detail, dialog hủy (PR #179) | cùng README |
| Giao diện | VND, múi giờ Asia/Ho_Chi_Minh | Role A đo trên History và Detail | cùng README |

**Gap Role A đã biết và chưa làm:** đo thêm ca tìm kiếm có dữ liệu và kiểm tra payload, phân trang (Role D yêu cầu ở mục minor), vì cần dựng lại Core và PostgreSQL, và ổ đĩa còn ít; liên kết kết quả mặc định của CI cho coverage thay vì chỉ lần chạy với timeout 15 giây; cập nhật tab 04, 08, 09 và `docs/testing.md` (việc của cả nhóm). Lần timeout 15 giây là bước chạy lại của một test bcrypt đã biết là chập chờn, không phải lý do bỏ ngưỡng; kết quả mặc định nằm trong job CI ở trên.
