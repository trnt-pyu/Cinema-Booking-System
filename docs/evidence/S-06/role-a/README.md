# S-06 — Role A: tài liệu frontend

Đối chiếu tại HEAD `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`, ngày 2026-12-16 (giờ địa phương). Các README feature mô tả mã và test hiện có:

- [Auth](../../../../frontend/src/features/auth/README.md)
- [Account](../../../../frontend/src/features/account/README.md)
- [Tickets](../../../../frontend/src/features/tickets/README.md)
- [Đối chiếu kiến trúc frontend](frontend-architecture-check.md): khác biệt về route, state và module so với tài liệu kiến trúc cũ.
- [Tổng hợp đóng góp](contribution-summary.md): commit reachable từ HEAD, lọc author và issue theo metadata Git.
- [Lint](frontend-lint.txt): `npm run lint`, exit 0.
- [Test feature](frontend-tests.txt): `npm test -- src/features/auth src/features/account src/features/tickets`, 13 tệp và 170 test đạt, exit 0.

Đã đọc router, client API liên quan, mã feature và Git log; so sánh tĩnh các phạm vi nêu trong bảng kiến trúc. Đã cài dependency frontend bằng `npm ci --ignore-scripts --no-audit --no-fund` và xóa thư mục dependency mới tạo sau khi chạy. Không chạy toàn bộ test frontend, backend, trình duyệt hoặc dịch vụ thật; không kiểm chứng mọi nhận định khác trong tài liệu kiến trúc. Git metadata không xác thực độc lập danh tính GitHub hoặc gán issue cho subject không có khóa.
- [Danh sách đầu ra #48](final-deliverables-checklist.md): đối chiếu với owner và trạng thái, không phải nghiệm thu.

**Phần Role A còn lại cho #48 (chưa làm):** viết `frontend/src/features/cinema/README.md` (module do Role A sở hữu theo `docs/roles.md`, hiện chưa có README) và cập nhật toàn bộ `docs/frontend-architecture.md` (mới chỉ thêm ghi chú đầu tài liệu); tổng hợp đóng góp theo PR cho tab 11 (xem giới hạn 36 commit trong [contribution-summary.md](contribution-summary.md)). `features/auth/README.md` chưa ghi hai import chéo sang `admin` (`profileSchema` ở `AuthPages.jsx:9`, `setAdminAccessToken` ở `AuthProvider.jsx:3`).

