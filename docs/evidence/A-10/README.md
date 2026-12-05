# A-10 – Bằng chứng Public Cinema Listing và điều hướng sang phim (Issue #114)

**Base:** `main` `4571037` | **Commit code:** `e4e70c3` | **Ngày chạy:** 2026-12-05
**Môi trường:** Linux, Node.js, PostgreSQL 17 (Docker, tạm), backend Express và Vite dev server chạy local, Chrome headless (Playwright). Chưa chạy trên staging hay Render.

## 1. Kết quả chạy

| Hạng mục | Lệnh | Kết quả | Log |
| --- | --- | --- | --- |
| Frontend lint | `npm run lint` | Exit 0 | [frontend-lint.txt](frontend-lint.txt) |
| Frontend unit/component | `npx vitest run` | 170/170 (26 file; thêm 16 test so với 154) | [frontend-tests.txt](frontend-tests.txt) |
| Frontend build | `npm run build` | Thành công, chunk chính 345.55 kB (107.59 kB gzip) | [frontend-build.txt](frontend-build.txt) |
| Chạy thật với backend và DB | Playwright, 31 kiểm tra | 29 đạt, 1 lỗi do script (kiểm tra lại đạt), 1 lỗi thật ngoài A-10 (mục 4) | [e2e-log.txt](e2e-log.txt) |

Kiểm tra độ nhạy: đổi `cinemaId` trong liên kết thành tham số khác thì test "links to the movie filter" fail; cho tìm kiếm giữ nguyên số trang thì 2 test fail. Đã khôi phục và chạy lại đạt.

## 2. Đối chiếu Acceptance Criteria

| Tiêu chí | Bằng chứng | Trạng thái |
| --- | --- | --- |
| `/cinemas` không còn là `CinemaPlaceholder` | Route trỏ tới `CinemaListPage`; test router; e2e "placeholder text gone" | Có |
| Guest/Customer truy cập không cần đăng nhập | Trang không dùng token; e2e chạy ở trạng thái Guest | Có (Customer đăng nhập chưa chạy trên trình duyệt thật, route công khai không phân biệt vai trò) |
| Dữ liệu từ Cinema API thật | e2e: mọi request đi tới `/api/v1/cinemas`; không dùng `FALLBACK_CINEMAS` | Có |
| Tìm theo tên, địa chỉ; phân trang | e2e và test: `q`, `page`, hai đầu danh sách, trang vượt phạm vi | Có |
| Loading, error, retry, empty | Test `CinemaListPage.test.jsx` | Có (chưa chụp ảnh riêng trạng thái loading và error) |
| Điều hướng `/movies?cinemaId=<uuid>` | e2e: Rạp mẫu A, Rạp B, Rạp C với UUID thật | Có |
| Movie filter tương thích UUID thật | Đúng với rạp trong 10 rạp đầu; sai ở ô chọn với rạp từ thứ 11 | **Một phần**, xem mục 4 |
| Responsive 360/768/1280 | Ảnh bên dưới; không cuộn ngang, kể cả tên một từ rất dài | Có |
| Keyboard và accessibility | Test và e2e: Tab đi qua ô tìm kiếm, nút, liên kết; Enter tìm kiếm; ô tìm kiếm có label | Có (chưa kiểm tra bằng trình đọc màn hình) |
| Không regression Admin Cinema/Room/Seat, Auth/RBAC | Toàn bộ 170 test; URL mặc định của `cinemaApi.cinemas` giữ nguyên (`?page=n&limit=10`) | Có |
| Bảo toàn D-08/D-09 | Không đổi backend, auth, deploy | Có |
| Cross-role review, integrated acceptance | Chờ review của Role B, C, D | Chưa |

## 3. Ảnh

| Màn hình | Ảnh |
| --- | --- |
| Danh sách rạp 360 / 768 / 1280 | [360](cinemas-360.png) · [768](cinemas-768.png) · [1280](cinemas-1280.png) |
| Trang 2 (4 rạp, "Sau" bị vô hiệu) | [ảnh](cinemas-page2-1280.png) |
| Kết quả tìm kiếm `Test` | [ảnh](cinemas-search-1280.png) |
| Không có kết quả | [ảnh](cinemas-empty-1280.png) |
| `/movies?cinemaId=` của Rạp mẫu A và Rạp C (chưa có suất) | [A](movies-cinemaA-1280.png) · [C](movies-cinemaC-1280.png) |
| Lỗi hiển thị ô lọc ở rạp từ thứ 11 (mục 4) | [ảnh](movies-far-cinema-1280.png) |

Dữ liệu là dữ liệu giả tạo trong PostgreSQL tạm: 14 rạp, gồm tên và địa chỉ rất dài, địa chỉ rỗng, chuỗi HTML trong tên và địa chỉ.

## 4. Lỗi tìm thấy ngoài phạm vi A-10 (code của Role B)

Theo yêu cầu của Issue #114, A-10 không sửa logic Movie. Hai lỗi đã được ghi ở **#115**:

1. Ô lọc "Cụm rạp" ở `/movies` chỉ có 10 rạp đầu (`getCinemas` không phân trang). Với rạp từ thứ 11, URL có `cinemaId` nhưng ô chọn hiển thị "Tất cả rạp".
2. `GET /movies?cinemaId=` tính cả suất `draft`, nên "Phim demo" hiện ở Rạp mẫu A dù suất chưa mở bán.

## 5. Giới hạn

- Chỉ chạy local. Chưa kiểm tra trên staging hay Render; Role D cần kiểm tra sau khi PR được tích hợp.
- Customer đăng nhập chưa được kiểm tra trên trình duyệt thật.
- Chưa kiểm tra bằng trình đọc màn hình, chưa chụp ảnh trạng thái loading và error.
- Backend dùng `ILIKE '%q%'` mà không escape `%` và `_` trong từ khóa, nên tìm `%` khớp mọi rạp. Đây là hành vi của API Cinema hiện có, không đổi trong A-10.
- PR #116 đã merge vào main ngày 06/12/2026. Các tab Google Docs 05, 08, 11, 12 đã được đổi sang "đã merge"; Issue #114 vẫn mở chờ nghiệm thu tích hợp.
