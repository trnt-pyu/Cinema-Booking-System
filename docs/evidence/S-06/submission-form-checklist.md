# Checklist Nộp bài Đồ án Cuối kỳ & Biểu mẫu Google Form

> **Liên kết biểu mẫu nộp bài:** https://forms.gle/tvPxjVSTpphZaPck6
> **Bảng tính Project Contribution Report (mẫu):** https://docs.google.com/spreadsheets/d/1QmNKYdRQfenEnNSCCP6QiiE8zrneVNtaHLKDcc-Epl0/edit?usp=sharing
> **Nguyên tắc an toàn:** Không tự động gửi Google Form khi chưa có đủ link thật và chưa được cả nhóm xác nhận.

## 1. Năm hạng mục bắt buộc của nhóm

| STT | Hạng mục | Giá trị / Liên kết điền biểu mẫu | Trạng thái |
| :---: | --- | --- | :---: |
| 1 | **Project Contribution Report** (Google Sheets) | `https://docs.google.com/spreadsheets/d/1QmNKYdRQfenEnNSCCP6QiiE8zrneVNtaHLKDcc-Epl0/edit?usp=sharing` *(nhóm sao chép/điền đầy đủ 3 thành viên hoạt động + ghi chú Role C)* | `PENDING` |
| 2 | **YouTube Playlist** (tổng hợp video trình bày của tất cả thành viên, **có khung webcam thấy rõ khuôn mặt**) | `[CHỜ DÁN URL PLAYLIST YOUTUBE]` | `PENDING` |
| 3 | **Báo cáo PDF theo yêu cầu đồ án** | `docs/final-report/CineNova-Final-Report.pdf` (`22` trang, `3.23 MB`, SHA-256: `dfe9d8672aa888a394b73376ff714d442bb71b60ecf979419601b57d2853c14c`) | `READY (PR này)` |
| 4 | **Tự đánh giá theo 5 tiêu chí đầu tiên trong mục "Tiêu chí đánh giá"** | Xem bảng Mục 2 bên dưới (đã trình bày tại Chương 9.1 của PDF) | `REVIEW (chờ nhóm chốt %)` |
| 5 | **Nộp bài qua Google Form** | https://forms.gle/tvPxjVSTpphZaPck6 | `PENDING (sau khi đủ 1, 2, 4)` |

## 2. Giá trị tự đánh giá đề xuất (5 tiêu chí đầu tiên — thang 0%–100%, bước 10%)

> *Các mức dưới đây là đề xuất bám sát bằng chứng thực tế trong repository (`00f2bee`); nhóm cần thống nhất lần cuối trước khi chọn trên biểu mẫu.*

| # | Tiêu chí (nguyên văn trên Form) | Tỷ trọng | Mức đề xuất | Căn cứ chính |
| :---: | --- | :---: | :---: | --- |
| 1 | **Chức năng** | `40%` | **`80%`** | 5/5 luồng nghiệp vụ đầy đủ trên Docker Compose (`D-10` 16/16 PASS tại `8d57521`), hủy vé/hoàn tiền, B-12 catalog; Cloud Preview chạy chỉ đọc nên giữ mức thận trọng `80%`. |
| 2 | **Kiến trúc API, tài liệu** | `15%` | **`90%`** | 3 service Express SOA, `77` REST ops + `1` SSR route, OpenAPI 3.1 sinh từ Zod (`0` drift), Redocly lint, README đủ cho 3 service và 12 backend module. |
| 3 | **Kiến trúc front-end** | `10%` | **`90%`** | React 19, Vite, Router 8 Data Router, TanStack Query v5, Flux `useReducer` booking, `137.58 KB` gzip (`<= 250 KB`), SSR share benchmark thực tế (FCP `412 ms` vs `1854.4 ms`). |
| 4 | **Bảo mật, kiểm thử** | `15%` | **`90%`** | JWT 15m + HttpOnly refresh reuse detection, RBAC/IDOR, scrypt timing parity, HMAC + Ed25519 (<=60s), `1,310` Vitest, `services/api` coverage `75.40/64.55/84.11/76.46%`, D-10 `16/16` E2E. |
| 5 | **Giao diện, responsive** | `5%` | **`90%`** | `360/768/1280px` (`60/60` CDP PASS, `0` tràn ngang), Lighthouse Desktop `100/100/100/92`, `2,328` WCAG AA contrast checks (min `4.53`), 5-step keyboard `Tab`. |

## 3. Liên kết kỹ thuật sẵn dùng khi điền biểu mẫu

- **GitHub Repository:** `https://github.com/trnt-pyu/Cinema-Booking-System`
- **Cloud Preview SPA (Vercel):** `https://cinenova-cinema-booking.vercel.app/`
- **Backend Preview (Render):** `https://cinema-booking-staging.onrender.com/`
- **Swagger UI:** `https://cinema-booking-staging.onrender.com/docs/`
- **Health Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/health`
- **Readiness Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/ready`

## 4. Checklist cá nhân mỗi thành viên (trước khi bấm Gửi Form)

- [ ] **Role A (`@thandan1241`):** Hoàn tất video cá nhân có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Google Sheet, duyệt mức tự đánh giá 5 tiêu chí.
- [ ] **Role B (`@ntnghia1612`):** Hoàn tất video cá nhân có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Google Sheet, xác nhận PDF cuối cùng (`CineNova-Final-Report.pdf`).
- [ ] **Role D (`@trnt-pyu`):** Hoàn tất video cá nhân/demo có webcam thấy rõ mặt, xác nhận quyền repo cho giảng viên, ghép toàn bộ video thành 1 YouTube Playlist và dán link vào Form.
- [ ] **Xác nhận chung:** Thống nhất ngoại lệ quy mô nhóm 3 người (Role C `@ciroz217` đã rời nhóm, giữ attribution lịch sử) và bấm gửi `https://forms.gle/tvPxjVSTpphZaPck6`.
