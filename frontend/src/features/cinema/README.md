# Cinema frontend

Đối chiếu tĩnh HEAD `11a60bd`; đường dẫn mã dưới đây tính từ gốc repository.

## Trang và routes

- `/cinemas`: `frontend/src/features/cinema/CinemaListPage.jsx:11` hiển thị danh sách, tìm kiếm/phân trang qua URL, liên kết sang phim theo `cinemaId` (`:65`). Router khai báo loader tại `frontend/src/app/router.jsx:44`–`:50`.
- `/admin/cinemas` và `/admin/rooms`: `frontend/src/features/cinema/AdminCinemaPages.jsx:119`, `:441` quản lý rạp, phòng và ghế. Cả hai yêu cầu role admin ở router (`frontend/src/app/router.jsx:87`–`:88`); backend vẫn phải kiểm tra quyền.

## Query, API và phụ thuộc

`cinema-list.query.js:7` phân tích `q`/`page`, `:15` tạo query, `:23` tạo loader; stale time 30 giây (`:5`). Trang dùng `useQuery` (`CinemaListPage.jsx:16`), trang quản trị dùng `useQuery`, `useMutation`, `useQueryClient`, `useForm` (`AdminCinemaPages.jsx:1`–`:5`). `cinema.keys.js:2`–`:23` tách key public/admin và invalidation; `cinema.schemas.js:2` dùng schema chia sẻ trong `shared/validation/cinema.js`.

`cinema.api.js:1` dùng `request` của auth; `:7`–`:19` khai báo danh sách/tạo/sửa/xóa rạp, danh sách/tạo/sửa/xóa phòng và đọc/cập nhật ghế. Các mutation quản trị dùng token. Trang còn dùng AuthProvider và shared UI (`AdminCinemaPages.jsx:6`–`:18`).

## Kiểm thử

Các file hiện có: `CinemaListPage.test.jsx`, `cinema.api.test.js`, `cinema.keys.test.js`, `cinema.ui.test.jsx`; router còn có `frontend/src/app/router.integration.test.jsx`. Theo `frontend/package.json`, từ thư mục `frontend` (cần dependencies đã được cài sẵn):

```sh
npm run lint
npm test -- src/features/cinema
```

Chưa chạy các lệnh này trong lần sửa hiện tại; các test cinema chưa có kết quả mới được xác minh. Node yêu cầu `>=22.22.0` theo `frontend/package.json`.
