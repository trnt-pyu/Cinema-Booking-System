# A-12 — Trang chia sẻ phim (SSR)

`GET /share/movies/:id` nhận UUID và trả HTML tiếng Việt do Express dựng để mở trực tiếp hoặc tạo thẻ xem trước khi chia sẻ. Trang đọc được khi tắt JavaScript và liên kết đến `/movies/:id` để đặt vé.

Trang hiển thị tên, mô tả ngắn, áp phích, thể loại, đạo diễn, thời lượng, ngày công chiếu, phân loại, định dạng, ngôn ngữ và trạng thái của phim công khai. UUID dùng trong các liên kết. HTML không chứa suất chiếu, dữ liệu người dùng hay dữ liệu nội bộ.

Dữ liệu động được mã hóa khi chèn vào văn bản và thuộc tính HTML. Mô tả gộp khoảng trắng và giới hạn 200 ký tự Unicode, tính cả dấu ba chấm. Áp phích chỉ nhận URL HTTPS tuyệt đối không kèm thông tin đăng nhập. Trang không nhúng trailer. CSP mặc định của Helmet cho phép CSS nội tuyến. Riêng trang chia sẻ, `img-src` cho phép thêm HTTPS để tải áp phích.

`FRONTEND_ORIGIN` phải là origin HTTP(S) chính xác, không có dấu gạch chéo cuối, đường dẫn, query, fragment hoặc thông tin đăng nhập. Khi không đặt giá trị, trang bỏ canonical và `og:url`. Cấu hình origin không hợp lệ khiến Core từ chối khởi động. Áp phích HTTPS hợp lệ đã là URL tuyệt đối. Trang không lấy origin từ header của yêu cầu.

Phản hồi 200 dùng `Cache-Control: public, max-age=60`. Lỗi 400, 404, 429, 500 và 503 trả HTML với `no-store`. Phản hồi giới hạn 429 và 503 có `Retry-After`. Trang không dùng cookie hay xác thực. Bộ giới hạn D-09 dành riêng cho `/share` mặc định cho phép 600 yêu cầu mỗi IP trong 60 giây trên mỗi tiến trình.

## Chạy và kiểm thử cục bộ

- Khởi động Core từ `backend` bằng `npm run dev` với cơ sở dữ liệu đã cấu hình và một phim có sẵn. Có thể đặt `FRONTEND_ORIGIN=http://localhost:5173` để kiểm tra URL chia sẻ tuyệt đối.
- Chạy `npm run dev` trong `frontend`. Mở `http://localhost:5173/share/movies/<uuid>`. Vite chuyển tiếp `/share` đến `API_PROXY_TARGET`, mặc định là `http://localhost:3000`.
- Chạy `npx vitest run tests/share.test.js` trong `backend` để kiểm thử với dịch vụ phim giả lập và luồng truy vấn phim dùng cơ sở dữ liệu giả lập.

## Thay đổi cần Role D

Chưa thực hiện, chờ Role D.

- `deploy/staging/config.mjs`: dùng mẫu `/^\/share\/movies\/[^/]+\/?$/i` cho đúng một đoạn ID và để Core kiểm tra UUID. Cho `previewAllowed` chấp nhận mẫu này với GET và HEAD, rồi xét nhánh `/share` trong `previewDisposition` trước nhánh `non-api`. Trả `allow` cho lượt đọc khớp mẫu, `blocked` cho phương thức khác trên cùng mẫu và `not-found` cho đường dẫn khác trong `/share`. Giới hạn `previewPreflightAllowed` cho API và loại vùng `/share` khỏi `spaNavigation`.
- `deploy/staging/server.mjs`: sau middleware Preview và trước middleware phục vụ tệp SPA và `spaNavigation`, chuyển GET/HEAD khớp mẫu và có disposition `allow` thẳng tới `core(req, res, next)`, giữ nguyên URL gốc. Giữ Helmet ở lớp ngoài, nơi `img-src` đã cho phép HTTPS.
- `deploy/staging/config.test.mjs`: kiểm tra GET/HEAD đúng mẫu được phép và bỏ qua SPA, ID sai dạng vẫn đến Core để nhận 400, đường dẫn con thừa và phương thức khác bị từ chối, preflight không mở cho `/share`, và các quy tắc Preview hiện có vẫn hoạt động.

## Đo CSR và SSR

Khi frontend và API đang chạy, dùng `node scripts/perf/csr-ssr.mjs --origin http://localhost:5173 --movie <uuid>` với UUID của một phim công khai. Xem [hướng dẫn đo](../scripts/perf/README.md) để cấu hình Chrome, giới hạn CPU hoặc mạng và xuất JSON.
