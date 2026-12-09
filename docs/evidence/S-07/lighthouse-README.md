# Lighthouse trang chủ (desktop), RA-41

**Ngày:** 2026-12-06 | **Người chạy:** Role A (tác giả), chưa có reviewer chạy lại | **Code:** `main` `b0d033c`
**Cách chạy:** `npm ci` và `npm run build` ở `frontend/`, `vite preview` tại `http://127.0.0.1:4173/` (proxy `/api` tới backend thật `node src/server.js` và PostgreSQL 17 tạm đã `db:migrate` và `db:seed`), Lighthouse 13.6.0 `--preset=desktop` với Chrome headless, 3 lần liên tiếp. Báo cáo gốc của lần 2: `lighthouse-home-desktop-main-b0d033c.json`.

| Lần | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS | SI |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 1 | 100 | 97 | 100 | 92 | 0.3 s | 0.3 s | 10 ms | 0 | 0.5 s |
| 2 | 100 | 97 | 100 | 92 | 0.2 s | 0.2 s | 10 ms | 0 | 0.5 s |
| 3 | 100 | 97 | 100 | 92 | 0.2 s | 0.2 s | 10 ms | 0 | 0.5 s |

Mục tiêu của đề bài (Performance từ 80) đạt.

## Phát hiện
- **Accessibility 97, không phải 100 như bản đo B-08:** audit `color-contrast` lỗi ở các nút "Đặt Vé" của `MovieCard.jsx` (chữ `#0f172b` trên nền `#1447e6`, tương phản 2.6, cần 4.5). Nguyên nhân: `a { color: inherit }` trong `frontend/src/styles/globals.css` nằm ngoài cascade layer nên thắng `text-white` của Tailwind. Đã sửa ở nhánh `fix/A-14-link-color-contrast` (xóa quy tắc thừa, đã có sẵn trong preflight của Tailwind); trên nhánh đó đo 2 lần: Accessibility 100 cả hai, Performance 96 và 100 (96 là dao động giữa các lần chạy). Chưa merge, chưa có PR.
- **SEO 92:** `robots.txt` không hợp lệ vì `vite preview` trả `index.html` cho `/robots.txt`. Chưa kiểm tra trên staging.

## Giới hạn
- Chạy local trên `vite preview`, không phải staging hay HTTPS; máy phát triển, không phải môi trường chấm điểm.
- Một lần đo đầu bị loại vì `node_modules` cũ làm chunk chính lên 555 kB (bản sạch là 345.55 kB, khớp A-10); các số trên đều từ bản build sạch.
- Chỉ trang chủ. Các trang khác chưa đo.

**Sau mốc đo:** bản sửa tương phản đã merge ở PR #137 (chưa đo lại Lighthouse). File JSON đã bỏ `details` của `screenshot-thumbnails`, `final-screenshot` và `full-page-screenshot`; điểm và số liệu giữ nguyên.
