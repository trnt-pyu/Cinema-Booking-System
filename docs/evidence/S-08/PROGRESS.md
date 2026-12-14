# S08 · #177 · checkpoint chính thức · 14/12/2026

Giữ nguyên PR đã có khi tiếp tục. Đọc git status, git log và so remote HEAD trước khi sửa. Không thay đổi main, nhánh D10, volume hoặc DB người dùng. Kiểm tra runs theo đúng SHA từ GitHub Actions. Không công bố log thô, checkpoint giao dịch hoặc ảnh vé. [Vận hành và TMDB](operations.md) · [Manifest](media.json) · [Ma trận](README.md).

## Mốc 2941284 · đường dẫn trực tiếp và hợp đồng

- 4c78023 PASS 1.315/1.315 backend, 75,37% statements, 76,41% lines khi chạy hai worker. Không thay timeout. Linux QA 185/185 sau khi sửa C05 và B10, nhưng dùng thư mục nguồn gắn trực tiếp trong lúc làm phần hiển thị suất. Chạy lại trên snapshot cố định để nghiệm thu SHA.
- Đã bổ sung screening vào phản hồi seats không rỗng. Cùng truy vấn trả về phim, poster, rạp, phòng và giờ khi mở thẳng từ URL. Trước commit đã chạy PG seat-map 1/1 và RTL booking 76/76, cập nhật manifest OpenAPI. Cần chạy lại full suite và B11 tại HEAD.
- Còn mở A01 kiểm chứng nhiều browser context, A02 ảnh ẩn dữ liệu và các route ngoài B11, A03 quyền poster hãng, playback thực tế và ảnh sản phẩm, A04 kiểm tra lại các flow sau cập nhật, A05 CI mới. A06 và A07 đang chờ. Kiểm tra Draft PR theo head trước mọi lần tạo.
- Môi trường cục bộ s08final14 có 39 đơn B12 cùng 2 đơn kiểm chứng. Dùng cổng frontend 5973, Core 3900, Payment 3901, Mailpit 8925. Các môi trường thử cinema_test riêng biệt s08pg14 (5848) và s08pg-linux14. Không dùng DB của Compose để chạy integration.

Nhánh feat/S-08-final-product-remediation. Được push đúng nhánh này và duy trì duy nhất một Draft PR vào main. Không force push, không Ready, không xin review, merge hoặc đóng issue. D10 giữ nguyên. Không đưa e2e/, backend/ci-logs/ hoặc .cache/ vào commit. Các log cục bộ chứa dữ liệu QA, không chuyển ra ngoài.

## Đã khôi phục tại ce391c625acfbf523d69c4b32f74d078d981753e

- Đã giữ 8 commit cục bộ. Code profile, lịch sử, dashboard, media, danh mục, checkout và email còn nguyên. README, vai trò, ERD, API, kiến trúc, testing, traceability và operations đã cập nhật trong workspace.
- PASS ce391c6 · frontend lint, build, 524/524, 136,60 KiB gzip. Backend 76 route, drift và lint OpenAPI, D11 26 native + 1 PG, D06 1 PG. B11 60/60 CDP, Lighthouse 99/100/100/92, p95 danh sách tối đa 12,22 ms, ghế 9,43 ms. Log cục bộ hậu tố 6.
- FAIL ce391c6 · 1/1315 bài backend vượt timeout 5 giây trong auth.config-production. Không tăng timeout, chạy riêng lại. FAIL 08dab06 · Linux 183/185 do DTO sản phẩm thêm description. B10 đã cập nhật, C05 cần bổ sung kỳ vọng null.
- PASS 08dab06 · s08final14 tạo 39 đơn theo ba tag, trong đó 27 xác nhận, 6 hủy, 6 lỗi, 9 check-in. Chạy lại tag đầu tái dùng đủ 13 đơn. Tổng 9.141.000 VND, 36 vé. Mailpit nhận cả 6 loại, QR và mã tay trên thư vé. Migration 36, down 2, up 2 trong cinema_test riêng.
- Còn kiểm tra lại Linux, coverage, report 823.000, Guest trùng email, nguồn và phong cách ảnh, giao diện, evidence đã lọc, bàn giao D10. Không lấy kết quả cũ làm chứng nhận commit mới.

## Workstream H, F và G · Compose 08dab06

- Đối soát lại trong s08final14 bằng API với Manager SG, lọc đúng cinemaId, fromDate=2026-12-08, toDate=2026-12-14. PASS mua đơn 823.000, simulator succeeded, doanh thu tăng 823.000. Lúc chạy script QA đọc nhầm user.id thay cho userId trả về khi login. Tiếp tục từ đúng một đơn trùng số tiền, trạng thái và suất chiếu, không tạo lại đơn. Sau cancel, delta so với trước mua bằng 0. Không thể suy ra trạng thái ở đúng thời điểm UAT trước đây.
- PASS PATCH hồ sơ tài khoản QA, logout 200, giao dịch Guest cùng email thất bại, login lại thấy đơn Customer và không thấy Guest, đọc trực tiếp Guest trả 404. Browser context độc lập còn cần kiểm tra.
- PASS 6 loại email Mailpit qua API, OTP đăng ký và tra cứu, reset có CTA, email trùng, vé có CID và mã nhập tay, hủy. Không lưu OTP, QR, token hay nội dung thư vào Git.
