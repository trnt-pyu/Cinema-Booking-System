# Responsive Auth / Admin — S-03, Role A

- Ứng dụng: source `478e8cbf7cf623c6a8528f25fa7875e2120d255e` lấy từ git archive; `559d054` chỉ thêm docs/evidence, không phải SHA chạy CI `8d57521`. Thời điểm: 2026-12-20T06:28:24.406Z (UTC).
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

## Retest sau sửa source (run4)

[Log 60 ô](run4/run.txt), [số đo JSON](run4/results.json), [script audit](run4/audit.mjs), [script khởi động](run4/launch.mjs) và 60 ảnh `run4/<trạng-thái>-<viewport>.png`. Thời điểm hoàn tất: 2026-12-20 08:00:45 UTC. Bản sao ứng dụng lấy từ working tree tại HEAD `559d054e5dd9e974ebe307ef0c8d622266315c3f`, gồm thay đổi khi đó chưa commit trong `frontend/src/features/auth/AuthPages.jsx`, `frontend/src/features/cinema/AdminCinemaPages.jsx` và `frontend/src/features/auth/ProfilePage.test.jsx`. Source này sau đó được commit tại `f5be09a`. `git diff f5be09a HEAD -- frontend` rỗng tại HEAD `b8f392d`, nên run4 áp dụng cho frontend source hiện tại; run4 vẫn chạy trên cây chưa commit lúc đó, không phải CI. Chưa kiểm byte-by-byte toàn bộ cây chạy. SHA-256 đã ghi của ba file trên lần lượt là `21ba6642dadb7e49bdf8145328095df495ea2b56fa7cd1e0d09fec095f5ec4fd`, `dc61d525792165c5cf1dbe77125a4bfd72b343a6804ccb8d2d33711ac9df11f2`, `02dabb2fcf2c022103d1e106e53b8688f0b09add44a3ae8e2ec3757ecd36c491`; đối chiếu `git show f5be09a:<đường-dẫn> | sha256sum` cho kết quả trùng cả ba hash. Không có bản sao toàn bộ cây run4 để đối chiếu trực tiếp. Test ProfilePage được sao chép nhưng **không chạy component test** trong lượt audit này; chờ CI mới trên HEAD #182.

Chrome Headless, HTTP local, PostgreSQL 16 Alpine, Node 24.22.3, dữ liệu tổng hợp; database mới chạy 37 migration, 3 seed chuẩn và [seed tổng hợp](seed.mjs). Cổng PostgreSQL 55441, Core 3070, Payment 3071, Vite 5181. Cùng 20 trạng thái × 360/768/1280 × 900 như run3. Script giữ các kiểm tra và ngưỡng run3, thêm thu thập số đo các target đã sửa và chờ heading; Profile chờ link lịch sử sau khi dữ liệu hiển thị. Một lượt thử bị ngắt vì snapshot lấy khi trang đang tải; một lượt hoàn chỉnh đầu thiếu số đo Profile 768/1280 vì dữ liệu chưa hiện. Chỉ số dưới đây là lượt chạy lại toàn bộ sau khi thêm điều kiện chờ Profile, không trộn kết quả các lượt.

| Kết quả raw | Run3 | Run4 |
| --- | ---: | ---: |
| PASS | 0 | 0 |
| FAIL | 60 | 60 |
| Chưa xác minh | 0 | 0 |

Trong run4, 60/60 ô không tràn document, có heading, không có input/select/textarea hiển thị thiếu label theo phép kiểm của script, không có console error/pageerror; mỗi ô tìm được một focus trong main/dialog có outline hoặc box-shadow tính toán khác none. Mỗi ô vẫn FAIL vì `smallTargets` không rỗng. Đây là các phép kiểm tự động hạn chế, không chứng minh mọi target có focus nhìn rõ, spacing hợp lệ hay toàn bộ accessibility đạt; screenshot và số liệu từng ô nằm trong JSON. Không có acceptance PASS toàn trang.

So sánh dưới đây dựa vào `smallTargets` [run3](run3/results.json) và `measuredTargets`/`smallTargets` [run4](run4/results.json); selector được nhận diện theo source, JSON ghi tag/text/href và kích thước làm tròn CSS px. Các số run3 chỉ có khi target bị liệt kê là nhỏ, không suy đoán các ô không xuất hiện.

| Nhóm target / selector nhận diện | Run3 → run4 (rộng × cao px) | Kết quả theo ngưỡng hộp 24×24 |
| --- | --- | --- |
| Login `p a[href="/register"]` | 54×19 → 54×24 | Hết nhỏ ở 360/768/1280 |
| Login `p a[href="/verify-email"]` | 96×19 ở 768/1280 → 96×24 ở cả ba | Hết nhỏ tại các ô run4; run3 360 không có số đo |
| Login `p a[href="/forgot-password"]` | 108×19 ở 360 → 108×24 ở cả ba | Hết nhỏ tại các ô run4; run3 768/1280 không có số đo |
| Register `p a[href="/login"]`; forgot `p a[href="/login"]` | 73×19 → 73×24; 128×19 → 128×24 | Hết nhỏ ở cả ba |
| Profile `a[href="/account/bookings"]`; `a[href="/forgot-password"]` | 90×20 → 90×24; 382×20 ở 768/1280 → 167×24 ở cả ba | Hết nhỏ tại các ô run4; run3 đổi mật khẩu 360 không có số đo |
| Cinema `a[href^="/admin/rooms?cinemaId="]` | 97×19 → 97×24 | Hết nhỏ ở cả ba, danh sách và form sửa |
| Room `button` tên Cấu hình ghế | 87×20 → 87×24 | Hết nhỏ ở cả ba, ba trạng thái phòng |
| Footer `footer li a` Phim đang chiếu / Phim sắp chiếu / Cụm rạp / Tra cứu vé | 110×19 / 100×19 / 56×19 / 68×19 → tương ứng không đổi | Chưa sửa, phối hợp Role B; [PublicLayout.jsx:135](../../../../../frontend/src/layouts/PublicLayout.jsx) |
| Footer `footer p a[href="/media-credits.html"]` Nguồn ảnh và trailer | 116×17 → 116×17 | Chưa sửa, phối hợp Role B; link inline, cần xét ngoại lệ |
| Admin header `a[href="/"]` Trang chủ (360); sidebar `aside a[href="/"]` ← Về trang chủ | 56×16 / 86×16 → không đổi | Chưa sửa, phối hợp Role B; sidebar ở 360 đang đóng, cần đo khi mở |
| Dashboard `a[href="/admin/bookings"]` Quản lý đơn vé; `a[href="/admin/reports"]` Báo cáo chi tiết | 120×22 / 122×22 → không đổi | Chưa sửa, phối hợp Role B; đây là nội dung DashboardPage, không phải thẻ layout |
| Skip link ẩn `a[href="#main-content"]`; checkbox combo `input[type="checkbox"]` | 1×1; 13×13 → không đổi | Skip link cần đo khi focus; checkbox cần đo vùng label. Chưa kết luận vi phạm |

Các kích thước trên chỉ xác nhận hộp được đo; chưa kiểm spacing, target tương đương hay ngoại lệ WCAG đầy đủ. Chưa kiểm sidebar khi mở, focus/keyboard toàn diện, spacing và label/vùng label thủ công, cũng như khả năng khám phá và điều khiển vùng cuộn nội bộ bảng phim ở 360. Các phần chung PublicLayout, DashboardLayout và DashboardPage cần phối hợp Role B. Chưa tạo/link issue hoặc PR fix riêng cho các mục còn lại — owner A/B; phối hợp [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179), [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183). Không tuyên bố hoàn tất #45.

## Phân loại toàn bộ mục bị đo nhỏ

Bảng sau nhóm **mọi loại** trong `smallTargets` của [JSON lần 3](run3/results.json); kích thước là CSS px đã làm tròn, selector nhận diện theo mã nguồn (JSON chỉ lưu tag/text/kích thước, không lưu selector). Phép kiểm chỉ xét hộp, không đo khoảng cách tới target khác hoặc vùng label; kết quả 60 FAIL không đồng nghĩa 60 lỗi WCAG. Ngoại lệ inline của WCAG 2.5.8 cần được xét theo ngữ cảnh, và target nhỏ có thể thỏa ngoại lệ spacing/equivalent; chưa kiểm đủ để kết luận vi phạm WCAG.

| Phân loại / trang, viewport | Selector nhận diện; kích thước đo được | Đánh giá và nguồn | Owner code |
| --- | --- | --- | --- |
| Link inline trong đoạn: login 360/768/1280 | `p a[href="/register"]` Đăng ký 54×19; `p a[href="/verify-email"]` Xác thực email 96×19 (768/1280); `p a[href="/forgot-password"]` Quên mật khẩu? 108×19 (360) | Trong đoạn văn; ứng viên ngoại lệ inline. Các link không được JSON liệt kê tại viewport còn lại không suy đoán số đo. `frontend/src/features/auth/AuthPages.jsx:182-196`. | A |
| Link inline trong đoạn: register, forgot, cả 3 viewport | `p a[href="/login"]` Đăng nhập 73×19; Quay lại đăng nhập 128×19 | Trong đoạn văn; ứng viên ngoại lệ inline. `AuthPages.jsx:198-203,250-253`. | A |
| Link inline footer, login/register/forgot/reset/profile, cả 3 viewport | `footer p a[href="/media-credits.html"]` Nguồn ảnh và trailer 116×17 | Trong đoạn văn; ứng viên ngoại lệ inline. `frontend/src/layouts/PublicLayout.jsx:138`. | Shared: B phụ trách layout, phối hợp A |
| Skip link, cùng 5 trang công khai, cả 3 viewport | `a[href="#main-content"]` 1×1 | Đang ẩn khi chưa focus, không tính là lỗi kích thước ở trạng thái này; cần kiểm khi focus. `PublicLayout.jsx:57`; audit chỉ xét box/display/visibility tại `run3/audit.mjs:22-23`. | Shared: B phụ trách layout, phối hợp A |
| Footer, cùng 5 trang công khai, cả 3 viewport | `footer li a[href="/movies?status=now_showing"]` 110×19; `footer li a[href="/movies?status=coming_soon"]` 100×19; `footer li a[href="/cinemas"]` 56×19; `footer li a[href="/tickets"]` 68×19 | Link điều hướng độc lập trong danh sách, hộp nhỏ; `PublicLayout.jsx:135`. Chưa đo spacing. | Shared: B phụ trách layout, phối hợp A |
| Profile, cả 3 viewport | `a[href="/account/bookings"]` 90×20; `a[href="/forgot-password"]` Đổi mật khẩu qua email 382×20 (chỉ 768/1280) | Link độc lập; `AuthPages.jsx:350-353,396`. Chưa đo spacing. | A |
| Admin: mọi 15 trạng thái, 360 | Header `a[href="/"]` Trang chủ 56×16 | Link độc lập; `frontend/src/layouts/DashboardLayout.jsx:84`. | Shared: B phụ trách layout, phối hợp A |
| Admin: mọi 15 trạng thái, cả 3 viewport | Sidebar `aside a[href="/"]` ← Về trang chủ 86×16 | Link độc lập; `DashboardLayout.jsx:171-173`. Ở 360 sidebar đóng và dịch ngoài màn hình (`:97-101`), không coi phép đo khi ẩn là lỗi đang hiển thị; cần kiểm khi mở. | Shared: B phụ trách layout, phối hợp A |
| Dashboard Admin, cả 3 viewport | `a[href="/admin/bookings"]` 120×22; `a[href="/admin/reports"]` 122×22 | Link độc lập; `frontend/src/features/admin/DashboardPage.jsx:84,101`. | B; phối hợp A |
| Rạp và form sửa rạp, cả 3 viewport | `a[href^="/admin/rooms?cinemaId="]` Quản lý phòng 97×19 | Link độc lập; `frontend/src/features/cinema/AdminCinemaPages.jsx:187-190`. Nhiều bản ghi có cùng kích thước. | A |
| Phòng + form tạo, sơ đồ ghế, form sửa phòng, cả 3 viewport | `button` tên Cấu hình ghế 87×20 | Nút độc lập; `AdminCinemaPages.jsx:582-588`. Hai nút cùng kích thước trong mỗi trạng thái. | A |
| Combo form tạo/sửa, cả 3 viewport | `input[type="checkbox"]` 13×13, Đang mở bán trên Checkout | Input có label bao quanh có thể được bấm (`frontend/src/features/admin/AdminCombosPage.jsx:474-481`); chưa đo vùng label, không kết luận target thực sự nhỏ hay vi phạm. | B; phối hợp A |

Owner theo [phân công](../../../../roles.md): A phụ trách Auth/Cinema, B phụ trách layout, báo cáo và giao diện liên quan; shared phối hợp A/B. `git blame` tại source trên: Profile `AuthPages.jsx:350-353` commit `2a1ae2a1`; Cinema `AdminCinemaPages.jsx:186-190,582-588` commit `9a3f3414` (Than); footer `PublicLayout.jsx:135` commit `63fcbe93`; sidebar `DashboardLayout.jsx:171-173` commit `7a5f8d90`; dashboard `DashboardPage.jsx:84` commit `069adfad`. Blame ghi lịch sử dòng, không tự xác lập owner hiện tại.

Inline trong đoạn là ngoại lệ WCAG 2.5.8 khi thỏa điều kiện inline; skip link đang ẩn cần đánh giá khi focus; checkbox có label cần đo toàn bộ vùng kích hoạt, không kết luận từ hộp input. Các trường hợp này không tự động là bug target.

**Danh sách bug ứng viên, link/nút độc lập có hộp dưới 24 px:**

- Profile: `frontend/src/features/auth/AuthPages.jsx:351-353,396` — owner A.
- Quản lý phòng và Cấu hình ghế: `frontend/src/features/cinema/AdminCinemaPages.jsx:186-191,582-588` — owner A.
- Footer: `frontend/src/layouts/PublicLayout.jsx:135` — shared, phối hợp B.
- Header và sidebar: `frontend/src/layouts/DashboardLayout.jsx:84,171-173` — shared, phối hợp B; sidebar cần kiểm khi mở.
- Dashboard: `frontend/src/features/admin/DashboardPage.jsx:84,101` — owner B, phối hợp A.

Tại thời điểm run3 chưa có issue/PR fix được tạo hoặc xác minh; xem retest run4 ở trên và commit `f5be09a` cho thay đổi source Role A. Vẫn cần đo spacing/target tương đương và kiểm focus keyboard toàn diện. Phối hợp [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) và [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) để tránh sửa trùng.

**Kết luận lịch sử run3, trước thay đổi source:** các link/nút độc lập nêu trên có hộp bấm đo được dưới mục tiêu dự án 24×24, đặc biệt header Admin, footer, dashboard, Quản lý phòng và Cấu hình ghế. Đây là kết quả theo ngưỡng dự án, chưa đủ để khẳng định vi phạm WCAG vì chưa đo spacing và target tương đương. Ảnh [danh sách phim 360](run3/movies-360.png) cho thấy bảng trong vùng cuộn ngang nội bộ; `document.scrollWidth` không đo tràn vùng con, chưa xác minh khả năng khám phá/điều khiển bằng bàn phím nên đây là ứng viên cần kiểm thêm, không khẳng định là bug. Đề xuất issue (chưa tạo, owner A/B): “Tăng target link/nút Auth footer và Admin lên tối thiểu 24px; rà soát cuộn ngang bảng phim tại 360px”, kèm JSON/ảnh và đo lại spacing/label; không gộp skip link hay link inline vào danh sách lỗi đã xác nhận.

## Đối chiếu B11

[Job B11 93/93, Lighthouse performance 100](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258) được Role B xác nhận trong review #182; thuộc `main` `8d57521`, không phải HEAD PR. Phạm vi xác định từ `backend/scripts/b11-live-browser-qa.mjs:1327-1400,1473-1507`: mỗi viewport 360×800, 768×1024, 1280×900 kiểm `/login`, `/register`, `/forgot-password`, `/verify-email`, `/reset-password` và Admin `/admin`, `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/showtimes`, `/admin/prices`, `/admin/combos`, `/admin/bookings`, `/admin/reports`, `/admin/users`. B11 kiểm đường dẫn, text, document overflow, lỗi mạng/console và các DOM/a11y checks được cấu hình (`:540-645,800-855`), không có phép đo target 24px trong audit đó; keyboard Admin chỉ `/admin/movies` 1280 (`:1493-1504`). B11 `/reset-password` kiểm thông báo link không hợp lệ, không phải form có token (`:1397-1400`).

Role A dùng 360/768/1280 × 900 trên source `478e8cb`: login/register/forgot, reset form với token giả, profile, 15 trạng thái Admin gồm các form và sơ đồ ghế như bảng trên; có phép đo target 24px. Không audit `/verify-email` bằng Role A, đã có route này trong B11 theo script. Chưa thao tác lưu, chưa kiểm form sửa suất chiếu, contrast toàn bộ, trình duyệt khác, thiết bị thật, zoom, screen reader hay HTTPS/staging. Form reset chỉ chụp giao diện, không chứng minh email/reset thật.

## Chạy lại

Các script [audit lần 2](audit.mjs), [audit lần 3](run3/audit.mjs), [seed](seed.mjs), [launch](launch.mjs) là bằng chứng, cần bản sao HEAD và dependency riêng. Seed chỉ dùng database cô lập; đặt `DATABASE_URL`, `S03R_WORK`, và nếu muốn `S03R_PASSWORD` cho mật khẩu tổng hợp (mặc định trong script). Chạy migration/seed chuẩn trước seed tổng hợp; dựng Core/Payment, Vite và PostgreSQL theo cổng trên rồi chạy `S03R_WORK=<thu-muc-lam-viec-co-lap> node docs/evidence/S-03/role-a/responsive/run3/audit.mjs`. Các file log/ảnh ghi đè khi chạy cùng thư mục: sao chép script và output sang thư mục mới để giữ lịch sử. Bản chạy không dùng hướng dẫn A-11 integration-rerun vì thư mục đó không tồn tại trên nhánh này.
