# Nhật ký S08 · 14/12/2026

Nhánh feat/S-08-final-product-remediation. Chỉ commit tại máy, không đẩy, không mở PR hay xin review. D10 giữ nguyên. Không đưa e2e/, backend/ci-logs/ hoặc .cache/ vào commit. Các log cục bộ chứa dữ liệu QA, không chuyển ra ngoài.

## Đã khôi phục tại ce391c625acfbf523d69c4b32f74d078d981753e

- Đã giữ 8 commit cục bộ. Code profile, lịch sử, dashboard, media, danh mục, checkout và email còn nguyên. README, vai trò, ERD, API, kiến trúc, testing, traceability và operations đã cập nhật trong workspace.
- PASS ce391c6 · frontend lint, build, 524/524, 136,60 KiB gzip. Backend 76 route, drift và lint OpenAPI, D11 26 native + 1 PG, D06 1 PG. B11 60/60 CDP, Lighthouse 99/100/100/92, p95 danh sách tối đa 12,22 ms, ghế 9,43 ms. Log cục bộ hậu tố 6.
- FAIL ce391c6 · 1/1315 bài backend vượt timeout 5 giây trong auth.config-production. Không tăng timeout, chạy riêng lại. FAIL 08dab06 · Linux 183/185 do DTO sản phẩm thêm description. B10 đã cập nhật, C05 cần bổ sung kỳ vọng null.
- PASS 08dab06 · s08final14 tạo 39 đơn theo ba tag, trong đó 27 xác nhận, 6 hủy, 6 lỗi, 9 check-in. Chạy lại tag đầu tái dùng đủ 13 đơn. Tổng 9.141.000 VND, 36 vé. Mailpit nhận cả 6 loại, QR và mã tay trên thư vé. Migration 36, down 2, up 2 trong cinema_test riêng.
- Còn kiểm tra lại Linux, coverage, report 823.000, Guest trùng email, nguồn và phong cách ảnh, giao diện, evidence đã lọc, bàn giao D10. Không lấy kết quả cũ làm chứng nhận commit mới.
