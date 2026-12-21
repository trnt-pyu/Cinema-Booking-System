# Checklist Nộp bài Đồ án Cuối kỳ & Biểu mẫu Google Form

> **Liên kết biểu mẫu nộp bài:** https://forms.gle/tvPxjVSTpphZaPck6
> **Project Contribution Report (bản chính thức của nhóm):** https://docs.google.com/spreadsheets/d/1oDnD_-jUxwlZuD5UF3x3YeyPGa7vE4cAfnwW7rsrLng/edit
> **Mẫu gốc giảng viên (chỉ tham khảo, không nộp link này):** https://docs.google.com/spreadsheets/d/1QmNKYdRQfenEnNSCCP6QiiE8zrneVNtaHLKDcc-Epl0/edit?usp=sharing
> **Nguyên tắc an toàn:** Không tự động gửi Google Form khi chưa có đủ link thật và chưa được cả nhóm xác nhận.

## 1. Năm hạng mục bắt buộc của nhóm

| STT | Hạng mục | Giá trị / Liên kết điền biểu mẫu | Trạng thái |
| :---: | --- | --- | :---: |
| 1 | **Project Contribution Report** (Google Sheets) | `https://docs.google.com/spreadsheets/d/1oDnD_-jUxwlZuD5UF3x3YeyPGa7vE4cAfnwW7rsrLng/edit` | `IN REVIEW (xác minh quyền & sign-off)` |
| 2 | **YouTube Playlist** (tổng hợp video trình bày của tất cả thành viên, **có khung webcam thấy rõ khuôn mặt**, 1080p) | `[CHỜ DÁN URL PLAYLIST YOUTUBE]` | `PENDING` |
| 3 | **Báo cáo PDF theo yêu cầu đồ án** | `docs/final-report/CineNova-Final-Report.pdf` (`35` trang, `2.78 MB`, SHA-256: `3c62396d649f4033b5a774ac9c2d8cc9c2fd419e3e2d6853e761f5f8615130a1`, mã nguồn XeLaTeX `docs/final-report/main.tex`) | `IN REVIEW (PR #189)` |
| 4 | **Tự đánh giá theo 5 tiêu chí đầu tiên trong mục "Tiêu chí đánh giá"** | Xem bảng Mục 2 bên dưới (trình bày tại Chương 9.1 của PDF) | `REVIEW (chờ nhóm chốt %)` |
| 5 | **Nộp bài qua Google Form** | https://forms.gle/tvPxjVSTpphZaPck6 | `PENDING (sau khi đủ 1, 2, 3, 4)` |

## 2. Giá trị tự đánh giá đề xuất (5 tiêu chí đầu tiên — thang 0%–100%, bước 10%)

> *Tổng trọng số 5 tiêu chí đầu = `85%`. Điểm quy đổi theo mức đề xuất = **`72.5 / 85`**. Nhóm cần thống nhất lần cuối trước khi chọn trên Google Form.*

| # | Tiêu chí (nguyên văn trên Form) | Tỷ trọng | Mức đề xuất | Căn cứ chính |
| :---: | --- | :---: | :---: | --- |
| 1 | **Chức năng** | `40%` | **`80%`** | 5/5 luồng nghiệp vụ đầy đủ trên Docker Compose (`D-10` 16/16 PASS tại `8d57521`), hủy vé/hoàn tiền, B-12 catalog; Cloud Preview chạy chỉ đọc nên giữ mức thận trọng `80%`. |
| 2 | **Kiến trúc API, tài liệu** | `15%` | **`90%`** | 3 service Express SOA, `77` REST ops + `1` SSR route, OpenAPI 3.1 sinh từ Zod (`0` drift), Redocly lint, README đủ cho 3 service và 12 backend module. |
| 3 | **Kiến trúc front-end** | `10%` | **`90%`** | React 19, Vite, Router 8 Data Router, TanStack Query v5, Flux `useReducer` booking, `137.58 KB` gzip (`<= 250 KB`), SSR share benchmark thực tế (FCP `412 ms` vs `1854.4 ms`). |
| 4 | **Bảo mật, kiểm thử** | `15%` | **`90%`** | JWT 15m + HttpOnly refresh reuse detection, RBAC/IDOR, scrypt timing parity, HMAC + Ed25519 (<=60s), `1,310` Vitest, `services/api` coverage `75.40/64.55/84.11/76.46%`, D-10 `16/16` E2E. |
| 5 | **Giao diện, responsive** | `5%` | **`90%`** | `360/768/1280px` (`60/60` CDP PASS, `0` tràn ngang), Lighthouse Desktop trang chủ `100/100/100/92`, kiểm tra tương phản DOM tự động trên các trang đã đo không phát hiện lỗi (min `4.53`); *chưa đánh giá WCAG AA đầy đủ toàn hệ thống*. |

## 3. Liên kết kỹ thuật sẵn dùng khi điền biểu mẫu

- **GitHub Repository (`PUBLIC`):** `https://github.com/trnt-pyu/Cinema-Booking-System` *(repo đã công khai, không cần cấp quyền riêng cho giảng viên)*
- **Cloud Preview SPA (Vercel):** `https://cinenova-cinema-booking.vercel.app/`
- **Backend Preview (Render):** `https://cinema-booking-staging.onrender.com/`
- **Swagger UI:** `https://cinema-booking-staging.onrender.com/docs/`
- **Health Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/health`
- **Readiness Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/ready`

## 4. Checklist cá nhân mỗi thành viên (trước khi bấm Gửi Form)

- [ ] **Role A — Phan Đan Thần (`24127538`, `@thandan1241`):** Hoàn tất video cá nhân có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Contribution Report, duyệt mức tự đánh giá 5 tiêu chí.
- [ ] **Role B — Ngô Trung Nghĩa (`19127484`, `@ntnghia1612`):** Hoàn tất video cá nhân (`02 - 19127484 - Ngô Trung Nghĩa`, 1080p, webcam, caption Task No., minh chứng GitHub trực tiếp), xác nhận dòng đóng góp trong Contribution Report, hoàn thiện PR báo cáo cuối kỳ.
- [ ] **Role D — Trần Thị Ngọc Trâm (`24127563`, `@trnt-pyu`):** Hoàn tất video cá nhân/demo có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Contribution Report, ghép toàn bộ video thành 1 YouTube Playlist và dán link vào Form.
- [ ] **Xác nhận chung:** Ghi nhận đúng đóng góp lịch sử của Role C (`21126050` — Nguyễn Hoàng Anh, đã ngừng tham gia giữa kỳ) trong Contribution Report; cả 3 thành viên hiện tại thống nhất mức tự đánh giá 5 tiêu chí và gửi https://forms.gle/tvPxjVSTpphZaPck6.
