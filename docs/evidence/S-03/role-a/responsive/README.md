# Responsive Auth / Admin — S-03, Role A

- Ứng dụng: HEAD PR `478e8cbf7cf623c6a8528f25fa7875e2120d255e`; mã lấy từ git archive, không phải SHA chạy CI `8d57521`. Thời điểm: 2026-12-20T06:28:24.406Z (UTC).
- Local HTTP, PostgreSQL 16 Alpine, Node 24.22.3, Chrome Headless 158.0.8127.36, Playwright 1.56.1; Core 3050, Payment 3051, Vite 5180, PostgreSQL 55440. Dữ liệu catalog và hai tài khoản là tổng hợp. Migration 37 và seed chuẩn 3 file đã chạy trên DB mới, sau đó seed catalog và tài khoản tổng hợp.
- [Lần 1](run1/run.txt) bị ngắt: 403 login do origin, hash tài khoản seed sai; ảnh còn giữ. Lần 2 [log](run.txt), [JSON checkpoint](results.json): bị ngắt sau 429 do đăng nhập lặp, các ô 1280 chưa hoàn tất. Hai lần đầu khởi động Core/Payment còn lỗi cấu hình khóa dịch vụ; tạo khóa Ed25519 tạm rồi khởi động lại. Lần 3 khởi động lại service và tái sử dụng phiên; [log](run3/run.txt), [JSON](run3/results.json), [script](run3/audit.mjs). Không ghi nhận kết quả chưa chạy là PASS.

## Kết quả lần 3

FAIL là ít nhất một kiểm tra tự động không đạt; ô liên kết tới ảnh chụp. Bộ kiểm tìm tất cả mục tương tác có kích thước hộp nhỏ hơn 24×24 CSS px, kể cả link điều hướng chung. Không khẳng định mỗi nội dung trang đều có lỗi riêng. 60/60 ô FAIL; 0 PASS, 0 chưa xác minh trong 20 trạng thái dưới đây.

| Trang / trạng thái | 360 × 900 | 768 × 900 | 1280 × 900 |
| --- | --- | --- | --- |
| Đăng nhập | [FAIL](run3/login-360.png) | [FAIL](run3/login-768.png) | [FAIL](run3/login-1280.png) |
| Đăng ký | [FAIL](run3/register-360.png) | [FAIL](run3/register-768.png) | [FAIL](run3/register-1280.png) |
| Quên mật khẩu | [FAIL](run3/forgot-360.png) | [FAIL](run3/forgot-768.png) | [FAIL](run3/forgot-1280.png) |
| Đặt lại mật khẩu (token giả) | [FAIL](run3/reset-form-360.png) | [FAIL](run3/reset-form-768.png) | [FAIL](run3/reset-form-1280.png) |
| Hồ sơ Customer | [FAIL](run3/profile-360.png) | [FAIL](run3/profile-768.png) | [FAIL](run3/profile-1280.png) |
| Dashboard Admin | [FAIL](run3/dashboard-360.png) | [FAIL](run3/dashboard-768.png) | [FAIL](run3/dashboard-1280.png) |
| Danh sách phim | [FAIL](run3/movies-360.png) | [FAIL](run3/movies-768.png) | [FAIL](run3/movies-1280.png) |
| Form tạo phim | [FAIL](run3/movies-create-360.png) | [FAIL](run3/movies-create-768.png) | [FAIL](run3/movies-create-1280.png) |
| Form sửa phim | [FAIL](run3/movies-edit-360.png) | [FAIL](run3/movies-edit-768.png) | [FAIL](run3/movies-edit-1280.png) |
| Rạp + form tạo | [FAIL](run3/cinemas-360.png) | [FAIL](run3/cinemas-768.png) | [FAIL](run3/cinemas-1280.png) |
| Form sửa rạp | [FAIL](run3/cinemas-edit-360.png) | [FAIL](run3/cinemas-edit-768.png) | [FAIL](run3/cinemas-edit-1280.png) |
| Phòng, chưa chọn rạp | [FAIL](run3/rooms-360.png) | [FAIL](run3/rooms-768.png) | [FAIL](run3/rooms-1280.png) |
| Phòng + form tạo | [FAIL](run3/rooms-detail-360.png) | [FAIL](run3/rooms-detail-768.png) | [FAIL](run3/rooms-detail-1280.png) |
| Sơ đồ ghế | [FAIL](run3/rooms-detail-seats-360.png) | [FAIL](run3/rooms-detail-seats-768.png) | [FAIL](run3/rooms-detail-seats-1280.png) |
| Form sửa phòng | [FAIL](run3/rooms-detail-edit-360.png) | [FAIL](run3/rooms-detail-edit-768.png) | [FAIL](run3/rooms-detail-edit-1280.png) |
| Suất chiếu | [FAIL](run3/showtimes-360.png) | [FAIL](run3/showtimes-768.png) | [FAIL](run3/showtimes-1280.png) |
| Form tạo suất chiếu | [FAIL](run3/showtimes-create-360.png) | [FAIL](run3/showtimes-create-768.png) | [FAIL](run3/showtimes-create-1280.png) |
| Combo | [FAIL](run3/combos-360.png) | [FAIL](run3/combos-768.png) | [FAIL](run3/combos-1280.png) |
| Form tạo combo | [FAIL](run3/combos-create-360.png) | [FAIL](run3/combos-create-768.png) | [FAIL](run3/combos-create-1280.png) |
| Form sửa combo | [FAIL](run3/combos-edit-360.png) | [FAIL](run3/combos-edit-768.png) | [FAIL](run3/combos-edit-1280.png) |

Trong tất cả 60 trạng thái: document scrollWidth = clientWidth; bộ kiểm không tìm thấy input/select/textarea đang hiển thị thiếu label liên kết, aria-label và aria-labelledby; có heading h1/h2; Tab tìm được một phần tử trong main/dialog có kích thước dương và outline hoặc box-shadow tính toán khác none; không ghi nhận console error/pageerror. Số liệu chi tiết từng ô ở JSON. Đó là các kiểm tra máy, chưa đủ chứng minh tên heading hợp lý, mọi phần tử chính truy cập bằng Tab hay focus thực sự dễ nhìn; chưa đánh giá thủ công toàn diện.

## Phân loại toàn bộ mục bị đo nhỏ

Bảng sau nhóm **mọi loại** trong `smallTargets` của [JSON lần 3](run3/results.json); kích thước là CSS px đã làm tròn, selector nhận diện theo mã nguồn (JSON chỉ lưu tag/text/kích thước, không lưu selector). Phép kiểm chỉ xét hộp, không đo khoảng cách tới target khác hoặc vùng label; kết quả 60 FAIL không đồng nghĩa 60 lỗi WCAG. Ngoại lệ inline của WCAG 2.5.8 cần được xét theo ngữ cảnh, và target nhỏ có thể thỏa ngoại lệ spacing/equivalent; chưa kiểm đủ để kết luận vi phạm WCAG.

| Phân loại / trang, viewport | Selector nhận diện; kích thước đo được | Đánh giá và nguồn |
| --- | --- | --- |
| Link inline trong đoạn: login 360/768/1280 | `p a[href="/register"]` Đăng ký 54×19; `p a[href="/verify-email"]` Xác thực email 96×19 (768/1280); `p a[href="/forgot-password"]` Quên mật khẩu? 108×19 (360) | Trong đoạn văn; ứng viên ngoại lệ inline. Các link không được JSON liệt kê tại viewport còn lại không suy đoán số đo. `frontend/src/features/auth/AuthPages.jsx:182-196`. |
| Link inline trong đoạn: register, forgot, cả 3 viewport | `p a[href="/login"]` Đăng nhập 73×19; Quay lại đăng nhập 128×19 | Trong đoạn văn; ứng viên ngoại lệ inline. `AuthPages.jsx:198-203,250-253`. |
| Link inline footer, login/register/forgot/reset/profile, cả 3 viewport | `footer p a[href="/media-credits.html"]` Nguồn ảnh và trailer 116×17 | Trong đoạn văn; ứng viên ngoại lệ inline. `frontend/src/layouts/PublicLayout.jsx:138`. |
| Skip link, cùng 5 trang công khai, cả 3 viewport | `a[href="#main-content"]` 1×1 | Đang ẩn khi chưa focus, không tính là lỗi kích thước ở trạng thái này; cần kiểm khi focus. `PublicLayout.jsx:57`; audit chỉ xét box/display/visibility tại `run3/audit.mjs:22-23`. |
| Footer, cùng 5 trang công khai, cả 3 viewport | `footer li a[href="/movies?status=now_showing"]` 110×19; `footer li a[href="/movies?status=coming_soon"]` 100×19; `footer li a[href="/cinemas"]` 56×19; `footer li a[href="/tickets"]` 68×19 | Link điều hướng độc lập trong danh sách, hộp nhỏ; `PublicLayout.jsx:135`. Chưa đo spacing. |
| Profile, cả 3 viewport | `a[href="/account/bookings"]` 90×20; `a[href="/forgot-password"]` Đổi mật khẩu qua email 382×20 (chỉ 768/1280) | Link độc lập; `AuthPages.jsx:350-353,396`. Chưa đo spacing. |
| Admin: mọi 15 trạng thái, 360 | Header `a[href="/"]` Trang chủ 56×16 | Link độc lập; `frontend/src/layouts/DashboardLayout.jsx:84`. |
| Admin: mọi 15 trạng thái, cả 3 viewport | Sidebar `aside a[href="/"]` ← Về trang chủ 86×16 | Link độc lập; `DashboardLayout.jsx:169-173`. Ở 360 sidebar đóng và dịch ngoài màn hình (`:97-101`), không coi phép đo khi ẩn là lỗi đang hiển thị; cần kiểm khi mở. |
| Dashboard Admin, cả 3 viewport | `a[href="/admin/bookings"]` 120×22; `a[href="/admin/reports"]` 122×22 | Link độc lập; `frontend/src/features/admin/DashboardPage.jsx:84,101`. |
| Rạp và form sửa rạp, cả 3 viewport | `a[href^="/admin/rooms?cinemaId="]` Quản lý phòng 97×19 | Link độc lập; `frontend/src/features/cinema/AdminCinemaPages.jsx:187-190`. Nhiều bản ghi có cùng kích thước. |
| Phòng + form tạo, sơ đồ ghế, form sửa phòng, cả 3 viewport | `button` tên Cấu hình ghế 87×20 | Nút độc lập; `AdminCinemaPages.jsx:584-588`. Hai nút cùng kích thước trong mỗi trạng thái. |
| Combo form tạo/sửa, cả 3 viewport | `input[type="checkbox"]` 13×13, Đang mở bán trên Checkout | Input có label bao quanh có thể được bấm (`frontend/src/features/admin/AdminCombosPage.jsx:474-481`); chưa đo vùng label, không kết luận target thực sự nhỏ hay vi phạm. |

**Có lỗi UI thật cần dev sửa:** các link/nút độc lập nêu trên có hộp bấm đo được dưới mục tiêu dự án 24×24, đặc biệt header Admin, footer, dashboard, Quản lý phòng và Cấu hình ghế. Đây là kết quả theo ngưỡng dự án, chưa đủ để khẳng định vi phạm WCAG vì chưa đo spacing và target tương đương. Ảnh [danh sách phim 360](run3/movies-360.png) cho thấy bảng trong vùng cuộn ngang nội bộ; `document.scrollWidth` không đo tràn vùng con, chưa xác minh khả năng khám phá/điều khiển bằng bàn phím nên đây là ứng viên cần kiểm thêm, không khẳng định là bug. Đề xuất issue (chưa tạo, owner A/B): “Tăng target link/nút Auth footer và Admin lên tối thiểu 24px; rà soát cuộn ngang bảng phim tại 360px”, kèm JSON/ảnh và đo lại spacing/label; không gộp skip link hay link inline vào danh sách lỗi đã xác nhận.

## Đối chiếu B11

[Job B11 93/93, Lighthouse performance 100](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) được Role B xác nhận trong review #182; thuộc `main` `8d57521`, không phải HEAD PR. Phạm vi xác định từ `backend/scripts/b11-live-browser-qa.mjs:1327-1400,1473-1507`: mỗi viewport 360×800, 768×1024, 1280×900 kiểm `/login`, `/register`, `/forgot-password`, `/verify-email`, `/reset-password` và Admin `/admin`, `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/showtimes`, `/admin/prices`, `/admin/combos`, `/admin/bookings`, `/admin/reports`, `/admin/users`. B11 kiểm đường dẫn, text, document overflow, lỗi mạng/console và các DOM/a11y checks được cấu hình (`:540-645,800-855`), không có phép đo target 24px trong audit đó; keyboard Admin chỉ `/admin/movies` 1280 (`:1493-1504`). B11 `/reset-password` kiểm thông báo link không hợp lệ, không phải form có token (`:1397-1400`).

Role A dùng 360/768/1280 × 900 trên HEAD `478e8cb`: login/register/forgot, reset form với token giả, profile, 15 trạng thái Admin gồm các form và sơ đồ ghế như bảng trên; có phép đo target 24px. Không audit `/verify-email` bằng Role A, đã có route này trong B11 theo script. Chưa thao tác lưu, chưa kiểm form sửa suất chiếu, contrast toàn bộ, trình duyệt khác, thiết bị thật, zoom, screen reader hay HTTPS/staging. Form reset chỉ chụp giao diện, không chứng minh email/reset thật.

## Chạy lại

Các script [audit lần 2](audit.mjs), [audit lần 3](run3/audit.mjs), [seed](seed.mjs), [launch](launch.mjs) là bằng chứng, cần bản sao HEAD và dependency riêng. Seed chỉ dùng database cô lập; đặt `DATABASE_URL`, `S03R_WORK`, và nếu muốn `S03R_PASSWORD` cho mật khẩu tổng hợp (mặc định trong script). Chạy migration/seed chuẩn trước seed tổng hợp; dựng Core/Payment, Vite và PostgreSQL theo cổng trên rồi chạy `S03R_WORK=<thu-muc-lam-viec-co-lap> node docs/evidence/S-03/role-a/responsive/run3/audit.mjs`. Các file log/ảnh ghi đè khi chạy cùng thư mục: sao chép script và output sang thư mục mới để giữ lịch sử. Bản chạy không dùng hướng dẫn A-11 integration-rerun vì thư mục đó không tồn tại trên nhánh này.
