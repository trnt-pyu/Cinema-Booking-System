# A-12: bằng chứng trang chia sẻ phim (SSR)

Ngày chạy: 2026-12-06. Chrome thật (headless) + Vite dev (proxy `/share`) + backend Core + PostgreSQL 17 với dữ liệu seed, trên nhánh đã gộp `main` `b0d033c`. `FRONTEND_ORIGIN=http://localhost:5173`.

## Kết quả: 15/15 kiểm tra đạt ([e2e-log.txt](e2e-log.txt))
- Tắt JavaScript, ở 360px và 1280px: trang trả 200 qua proxy Vite, `h1` là tên phim, có liên kết "Xem phim và đặt vé" tới `/movies/<id>`.
- Bật JavaScript: ảnh áp phích tải được dưới CSP, không có lỗi console, không có phần tử `<script>`, không cuộn ngang ở 360px.
- Phim thử có tên `<script>alert(1)</script> "Evil" & 'Q'`, mô tả `"><img src=x onerror=alert(1)>`, áp phích `javascript:alert(1)`: tên hiện là chữ thường, không có thẻ `<script>`/`<img>`/`<b>` thật, không có hộp thoại, áp phích bị loại.
- Id không tồn tại trả 404 HTML, id sai dạng trả 400 HTML. Liên kết mở đúng trang SPA của phim.

Kiểm tra thêm bằng `curl` trên cổng 3000: 200 có `Cache-Control: public, max-age=60`, CSP với `img-src 'self' data: https:`, `X-Content-Type-Options: nosniff`, không có `Set-Cookie`; gửi `Host: evil.example` và `X-Forwarded-Host: evil.example` thì `evil` không xuất hiện trong nội dung; `HEAD` trả 200. `og:url` và `canonical` lấy từ `FRONTEND_ORIGIN`.

Ảnh: [share-nojs-360.png](share-nojs-360.png), [share-hostile-360.png](share-hostile-360.png).

## Chưa kiểm tra
Staging (cần Role D sửa deploy), HTTPS, Firefox/Safari, trình đọc màn hình, bộ xem trước của mạng xã hội, số đo CSR/SSR (script `scripts/perf/csr-ssr.mjs` mới được kiểm tra bằng `--self-test`, chưa chạy với máy chủ thật).

## Đo CSR so với SSR (cùng một phim, cùng một máy)
Chạy `scripts/perf/csr-ssr.mjs` (xem [scripts/perf/README.md](../../../../scripts/perf/README.md)) với bản build production của frontend (`vite preview`, proxy `/api` và `/share` tới backend local), Chrome mới cho mỗi lần chạy (không có cache). Số liệu thô: [csr-ssr-local.json](csr-ssr-local.json) (10 lần, không giới hạn) và [csr-ssr-local-throttled.json](csr-ssr-local-throttled.json) (5 lần, CPU chậm 4 lần, mạng Fast 3G).

Trung vị, đơn vị ms (CSR là `/movies/<id>`, SSR là `/share/movies/<id>`):

| Chỉ số | CSR | SSR | CSR, throttled | SSR, throttled |
|---|---|---|---|---|
| TTFB | 9 | 16 | 154 | 155 |
| FCP | 378 | 144 | 1848 | 436 |
| LCP | 802 | 224 | 2620 | 532 |
| Tên phim hiện trên màn hình | 672 | 108 | 2382 | 401 |
| Số request | 15 | 2 | 15 | 2 |
| HTML ban đầu có tên phim | Không | Có | Không | Có |

Cách đọc đúng:
- Đây là máy local, một phim, loopback, không phải staging hay Internet; chỉ dùng để so sánh tương đối giữa hai cách render, không phải số liệu hiệu năng triển khai.
- TTFB của SSR cao hơn vì phải truy vấn DB trước khi trả HTML; CSR trả HTML tĩnh rồi mới gọi API.
- Số byte truyền (CSR ~179 KB, SSR ~12.8 KB) không so sánh công bằng: hai trang hiển thị nội dung khác nhau (SPA tải cả bundle ứng dụng, trang SSR gần như không có tài nguyên ngoài ảnh áp phích).
- Lần chạy đầu trên Vite dev (không đóng gói, ~13 MB) không được dùng vì không đại diện.
- Chưa đo trên staging/Render, chưa đo nhiều phim hay nhiều thiết bị.
