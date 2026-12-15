# S08.2 — Ảnh nghiệm thu thủ công (15/12/2026)

22 ảnh người dùng cung cấp trong quá trình nghiệm thu sau checkpoint `b9070e66c08c5344aae4276e1196fdedbe65e816`. Môi trường theo quy trình: public/checkout `s08fresh20` (6173), quản trị `s08local15` (6073). Đây là bối cảnh do người dùng thực hiện, không phải phép xác minh độc lập image build SHA. Ảnh tải lên được chuyển từ WebP sang PNG, giữ nguyên kích thước pixel, không nâng kích thước và không sửa nội dung. Nhãn desktop/tablet/mobile mô tả bố cục; không chứng nhận kích thước viewport gốc từ ảnh tải lên.

| File | Pixel thực tế | Nội dung quan sát |
| --- | --- | --- |
| [b9070e6-home-desktop.png](b9070e6-home-desktop.png) | 1114 × 691 | Trang chủ, desktop |
| [b9070e6-home-tablet.png](b9070e6-home-tablet.png) | 656 × 865 | Trang chủ, tablet |
| [b9070e6-home-mobile.png](b9070e6-home-mobile.png) | 307 × 866 | Trang chủ, mobile |
| [b9070e6-movies-desktop.png](b9070e6-movies-desktop.png) | 1114 × 781 | Danh mục phim, desktop |
| [b9070e6-movies-mobile.png](b9070e6-movies-mobile.png) | 360 × 797 | Danh mục phim, mobile |
| [b9070e6-movie-detail-mobile.png](b9070e6-movie-detail-mobile.png) | 361 × 799 | Chi tiết Dune, mobile |
| [b9070e6-movie-detail-desktop.png](b9070e6-movie-detail-desktop.png) | 1115 × 781 | Chi tiết Dune, desktop |
| [b9070e6-trailer-desktop.png](b9070e6-trailer-desktop.png) | 1111 × 781 | Hộp thoại trailer Dune trước khi phát |
| [b9070e6-cinemas-desktop.png](b9070e6-cinemas-desktop.png) | 1115 × 780 | Danh sách bốn cụm rạp, desktop |
| [b9070e6-cinemas-mobile.png](b9070e6-cinemas-mobile.png) | 360 × 802 | Danh sách cụm rạp, mobile |
| [b9070e6-seat-map-desktop.png](b9070e6-seat-map-desktop.png) | 1116 × 782 | Sơ đồ ghế, D3 và F5 |
| [b9070e6-seat-map-mobile.png](b9070e6-seat-map-mobile.png) | 363 × 797 | Sơ đồ ghế, mobile, phần trên |
| [b9070e6-seat-map-mobile-summary.png](b9070e6-seat-map-mobile-summary.png) | 364 × 798 | Sơ đồ ghế, mobile, tóm tắt và CTA |
| [b9070e6-checkout-desktop.png](b9070e6-checkout-desktop.png) | 1113 × 780 | Checkout, hai combo, tổng 578.000 VND |
| [b9070e6-checkout-mobile-combos.png](b9070e6-checkout-mobile-combos.png) | 347 × 870 | Checkout mobile, combo |
| [b9070e6-checkout-mobile-summary.png](b9070e6-checkout-mobile-summary.png) | 364 × 799 | Checkout mobile, form trống và tổng tiền |
| [b9070e6-admin-dashboard-desktop.png](b9070e6-admin-dashboard-desktop.png) | 1114 × 783 | Admin dashboard, 29 đơn xác nhận, 38 vé, 9.291.000 VND |
| [b9070e6-admin-movies-desktop.png](b9070e6-admin-movies-desktop.png) | 1115 × 780 | Admin danh mục 24 phim |
| [b9070e6-admin-showtimes-desktop.png](b9070e6-admin-showtimes-desktop.png) | 1114 × 784 | Admin suất chiếu lưu trữ, không mở bán |
| [b9070e6-admin-reports-desktop.png](b9070e6-admin-reports-desktop.png) | 1113 × 778 | Admin báo cáo 14–15/12/2026 |
| [b9070e6-manager-dashboard-desktop.png](b9070e6-manager-dashboard-desktop.png) | 1111 × 788 | Manager, Sài Gòn Center, 14 đơn xác nhận |
| [b9070e6-manager-reports-desktop.png](b9070e6-manager-reports-desktop.png) | 1115 × 784 | Manager, tất cả rạp được phân công, 14–15/12/2026 |

## Phạm vi bằng chứng

- Poster: kết quả terminal người dùng gửi cho thấy 24/24 HTTP 200 image/jpeg trên từng frontend, tổng 48/48. Preflight read-only xác nhận 24 phim.
- Checkout: 320.000 + 149.000 + 109.000 = 578.000 VND; ảnh form trống trước giữ ghế/thanh toán.
- Dashboard và Reports Admin cùng hiển thị 9.291.000 VND, 38 vé, 29 đơn xác nhận. Manager hiển thị 3.963.000 VND, 17 vé, 14 đơn. Khoảng ngày báo cáo 14–15/12/2026; doanh thu theo ngày tạo đơn, lấp đầy theo ngày chiếu. 0/112 và 0/0 là hai trường hợp khác nhau.
- Suất phim lưu trữ và fixture xuất hiện trong quản trị với trạng thái không mở bán; ảnh public cho thấy bốn rạp. Không dùng ảnh này để chứng minh mọi yêu cầu RBAC hoặc mọi trường hợp archive.
- Trailer ảnh chụp trước khi phát; không tự chứng minh playback, Escape hay focus. Hai ảnh Manager không tự chứng minh cả hai assignment hoặc cross-scope denial.
- Không thấy mật khẩu, OTP, token, QR vé hoặc thông tin khách hàng trong vùng ảnh được cung cấp. Có nhãn email tài khoản QA dạng rút gọn và mã ID phim công khai trong màn hình quản trị.
- Bộ ảnh là evidence trực quan bổ sung, không thay thế B11, PostgreSQL, full route audit, thiết bị thật hoặc independent review.
