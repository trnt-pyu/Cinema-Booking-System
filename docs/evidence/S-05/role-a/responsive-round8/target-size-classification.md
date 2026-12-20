# Phân loại target size — round 8b

Nguồn [results.json](results.json), 42 lượt đo trên source `dcd6473bed043b3d67faa3ad50dc298b3a4c7148`; 38 lượt có ít nhất một hộp nhỏ hơn 24 px. Đây là số lượt, không phải số lỗi. Mỗi dòng dưới đây liệt kê toàn bộ lần xuất hiện của một nhóm cùng kích thước; số trong ngoặc là viewport px. JSON chỉ lưu tag, text và scope, không lưu CSS selector đầy đủ; selector dưới đây là mô tả nhận diện, không khẳng định duy nhất. Kích thước là px rộng × cao.

Skip link có `sr-only` và `focus:not-sr-only` tại `frontend/src/layouts/PublicLayout.jsx:57` trên HEAD tài liệu; dữ liệu không lưu kích thước khi focus. Phần tử ẩn chỉ có thể đánh giá khi hiện và có thể tương tác: **chưa xác minh** target khi focus. Inline exception chỉ áp dụng cho link trong câu/khối văn bản hoặc theo điều kiện tiêu chuẩn, không mặc định cho link điều hướng; spacing exception cần đo vòng tròn và các target lân cận. Không có dữ liệu spacing hoặc equivalent target, nên mọi ngoại lệ đều chưa xác minh; chưa kết luận lỗi WCAG thật từ box này.

| Nhóm / selector nhận diện | Kích thước | Route (viewport) | Owner / phân loại |
| --- | --- | --- | --- |
| `a — Chuyển tới nội dung chính` | 1 × 1 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; ẩn trước focus, cần đo khi focus. |
| `main a — Dune: Part Two` | 106 × 19 | / (360), /movies (360) | B; link tên phim; inline/spacing chưa xác minh. |
| `footer a — Phim đang chiếu` | 110 × 19 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; link điều hướng; inline/spacing chưa xác minh. |
| `footer a — Phim sắp chiếu` | 100 × 19 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; link điều hướng; inline/spacing chưa xác minh. |
| `footer a — Cụm rạp` | 56 × 19 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; link điều hướng; inline/spacing chưa xác minh. |
| `footer a — Tra cứu vé` | 68 × 19 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; link điều hướng; inline/spacing chưa xác minh. |
| `footer a — Nguồn ảnh và trailer` | 116 × 17 | / (360), /movies (360), /cinemas (360), /login (360), /register (360), /tickets (360), /profile (360), /account/bookings (360), / (768), /movies (768), /cinemas (768), /login (768), /register (768), /tickets (768), /profile (768), /account/bookings (768), / (1280), /movies (1280), /cinemas (1280), /login (1280), /register (1280), /tickets (1280), /profile (1280), /account/bookings (1280) | Shared A/B; link điều hướng; inline/spacing chưa xác minh. |
| `main a — Coco` | 33 × 19 | /movies (360) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Encanto` | 57 × 19 | /movies (360) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Gran Turismo` | 94 × 19 | /movies (360) | B; link tên phim; inline/spacing chưa xác minh. |
| `a — Trang chủ` | 56 × 16 | /admin (360), /admin/movies (360), /admin/cinemas (360), /admin/rooms (360), /admin/combos (360) | Shared A/B; link layout; spacing/chữ inline chưa xác minh. |
| `aside a — ← Về trang chủ` | 86 × 16 | /admin (360), /admin/movies (360), /admin/cinemas (360), /admin/rooms (360), /admin/combos (360), /admin (768), /admin/movies (768), /admin/combos (768), /admin (1280), /admin/movies (1280), /admin/cinemas (1280), /admin/rooms (1280), /admin/showtimes (1280), /admin/combos (1280) | Shared A/B; link layout; spacing/chữ inline chưa xác minh. |
| `main a — Quản lý đơn vé` | 120 × 22 | /admin (360), /admin (1280) | B; link dashboard; spacing/chữ inline chưa xác minh. |
| `main a — Báo cáo chi tiết` | 122 × 22 | /admin (360), /admin (1280) | B; link dashboard; spacing/chữ inline chưa xác minh. |
| `main a — A Quiet Place: Day One` | 182 × 22 | / (768), /movies (768), / (1280), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Avatar: Fire and Ash` | 161 × 22 | / (768), /movies (768), / (1280), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Bố già (bản điện ảnh)` | 169 × 22 | / (768), /movies (768), / (1280), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Dune: Part Two` | 122 × 22 | / (768), /movies (768), / (1280), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Coco` | 38 × 22 | /movies (768), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Encanto` | 65 × 22 | /movies (768), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |
| `main a — Gran Turismo` | 108 × 22 | /movies (768), /movies (1280) | B; link tên phim; inline/spacing chưa xác minh. |

Đối chiếu source hiện tại: footer `frontend/src/layouts/PublicLayout.jsx:135,138`, sidebar `frontend/src/layouts/DashboardLayout.jsx:84,171` và dashboard `frontend/src/features/admin/DashboardPage.jsx:84,101`. Source được đo là SHA khác; cần xác nhận selector và geometry trên release. [Script](audit-round8b.mjs) chỉ lấy box và focus đầu tiên trong main, không đo target khi focus của skip link.

Các route/viewport không có nhóm nhỏ trong JSON không được coi là chứng nhận AA. Action: A/B đo lại trên candidate, đánh giá context inline, spacing và target tương đương, sau đó sửa và retest nếu xác nhận vi phạm.

## Đo lại đợt 4F — source `532fc48`

[JSON hình học](round4f-spacing.json), [JSON viewport/skip](round4f-measurements.json), [phương pháp và giới hạn](README.md#đợt-4f--đo-lại-một-phần-2026-12-20). Skip link public lúc focus **221,98 × 48 px** tại cả ba viewport: đạt kích thước trong trạng thái đo. Năm link footer nhỏ trên từng route public được đo có vòng 24 px không chạm target hoặc vòng 24 px của target nhỏ khác (18 lượt route/viewport): **đạt phép kiểm spacing hình học ở các lượt đó**, chưa xác nhận toàn bộ ngoại lệ WCAG hoặc các route khác. Trang Home có 1/4/4 link main nhỏ tương ứng 360/768/1280, đều có vòng trống theo phép kiểm; `/movies` chưa tải đủ danh sách trong lượt spacing nên không phân loại các link phim. Các nhóm Admin được phân tích bên dưới; nhóm còn lại cần đo lại. Các con số này trên source #179, không phải HEAD #183.

### Phân loại Admin theo hình học 4F

Trong [round4f-measurements.json](round4f-measurements.json), `nearestGap` là khoảng cách ngắn nhất giữa các cạnh hộp của target, không phải kiểm giao vòng tròn đầy đủ. Tại `/admin` 360, link về trang chủ ở thanh trên 56,03 × 16 px có gap 235,97 px; hai link dashboard Quản lý đơn vé 120,22 × 22 px và Báo cáo chi tiết 122,44 × 22 px có gap lần lượt **64,64 px** và **531,41 px**. Các gap trên 24 px đủ để vòng bán kính 12 px quanh tâm không giao hộp hoặc vòng 24 px của target nhỏ khác trong tập được quét: đạt phép kiểm hình học spacing tại lượt đó; áp dụng ngoại lệ WCAG đầy đủ và trạng thái khác chưa xác minh.

Link sidebar Về trang chủ 86,27 × 16 px có gap **21 px** ở `/admin` cả 360/768/1280: chưa xác minh ngoại lệ, vì JSON không ghi kích thước target gần nhất và gap 21 px chưa loại trừ giao hai vòng 24 px. Không có link dashboard nhỏ trong dữ liệu `/admin` 1280; không suy ra đã đo đủ. `/movies` sau khi danh sách tải đủ: **chưa đo lại**. Tất cả là source `532fc48`, không phải phép đo browser sau thay đổi hiện tại; owner A/B đo lại candidate.

Review D10 yêu cầu chốt `/movies` sau tải đủ và các nhóm sidebar/dashboard ở 360/768/1280 trên candidate. Các số 4F ở trên vẫn là lịch sử: `nearestGap` riêng lẻ không chứng minh ngoại lệ spacing cho mọi target. Đã bổ sung phép đo candidate ở đợt 11 bên dưới; đây là giới hạn ở các trạng thái đã đo.


## Đợt 11 — candidate d2689fa

[Raw hình học, hàng xóm và focus](../round11/measurements.json); [phương pháp và ảnh](../round11/README.md). `/movies` chờ 8 thẻ xuất hiện và network idle; `/admin` dữ liệu seed, menu mobile mở để đo sidebar và đóng để đo dashboard ([lượt đầu](../round11/initial-closed.json)). Mỗi ô dưới là khoảng min–max trong nhóm, kích thước CSS px.

| Nhóm | 360 | 768 | 1280 | Phân loại trong trạng thái đã đo |
| --- | --- | --- | --- | --- |
| Poster 8 link | 156×234; gap 14 | 222×333; gap 26 | 284×426; gap 26 | Đạt kích thước 24×24. |
| Tiêu đề 8 link | 33,45–127,31 × 19–39; gap 42,69–63,53 | 38,23–182,36 × 22–46; gap 51 | 38,23–200,42 × 22–46; gap 51 | 4/8, 7/8, 7/8 có chiều cao dưới 24. Các link nhỏ không có giao hình học vòng tròn 24px với target trong tập quét; áp dụng ngoại lệ spacing 2.5.8 theo hình học tại lượt đo, các link còn lại đạt kích thước. |
| 16 link Thông tin/Đặt vé/Xem Trailer | 136×36–38; gap 8 | 91×38; gap 8 | 122×38; gap 8 | Đạt kích thước 24×24. |
| Sidebar 10 link điều hướng | 232×36; gap 0–37 khi menu mở | 232×36; gap 2–37 | 232×36; gap 2–37 | Đạt kích thước; 360 có overlay và các phần tử dashboard phía dưới được quét nên gap 0 không khẳng định va chạm target tương tác trong menu. [Round 12](../round12/README.md) kiểm keyboard/focus sau vá, không đo lại geometry. |
| Sidebar Về trang chủ | 86,27×16; gap 21 | 86,27×16; gap 21 | 86,27×16; gap 21 | Ngoại lệ spacing theo phép kiểm hình học, không phát hiện giao vòng với target được quét. |
| Dashboard Quản lý đơn vé | 120,22×22; gap 64,64 | 120,22×22; gap 63,51 | 120,22×22; gap 65 | Ngoại lệ spacing theo hình học. |
| Dashboard Báo cáo chi tiết | 122,44×22; gap 531,41 | 122,44×22; gap 373,02 | 122,44×22; gap 533,16 | Ngoại lệ spacing theo hình học. |

`nearestGap` là khoảng cách ngắn nhất giữa hai bounding box; với target nhỏ script còn kiểm vòng bán kính 12px quanh tâm có cắt box target khác hoặc vòng 12px của target nhỏ khác không. Danh sách quét là `a[href]`, `button`, input, select, textarea và `[role=button]` có box và style hiển thị; không kiểm hit-test, clipping, target giả lập bằng JS, phân mảnh dòng, hay mọi trạng thái. Do đó đây là kết luận theo geometry quan sát được, không chứng nhận toàn bộ tiêu chí WCAG. Kết quả focus/contrast sidebar lịch sử [ở round 11](../round11/README.md); [round 12](../round12/README.md) retest bản vá `ea8e7f3`: Tab đóng PASS, focus sau đóng bằng nút/link FAIL. Không đo lại geometry ở round 12.
