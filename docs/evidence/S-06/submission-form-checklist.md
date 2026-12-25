# S-06 Submission Form Checklist (`Part of #48`)

> **Google Form nộp bài:** https://forms.gle/tvPxjVSTpphZaPck6
> **Project Contribution Report (bản của nhóm):** https://docs.google.com/spreadsheets/d/1oDnD_-jUxwlZuD5UF3x3YeyPGa7vE4cAfnwW7rsrLng/edit
> *(Mẫu gốc của giảng viên dùng để tham khảo: https://docs.google.com/spreadsheets/d/1QmNKYdRQfenEnNSCCP6QiiE8zrneVNtaHLKDcc-Epl0/edit?usp=sharing)*
> **Nguyên tắc an toàn:** Không tự động gửi Google Form khi chưa có đủ liên kết thật và chưa được cả nhóm xác nhận thống nhất.

## 1. Năm hạng mục bắt buộc của nhóm

| STT | Hạng mục | Giá trị / Liên kết điền biểu mẫu | Trạng thái |
| :---: | --- | --- | :---: |
| 1 | **Project Contribution Report** (Google Sheets) | `https://docs.google.com/spreadsheets/d/1oDnD_-jUxwlZuD5UF3x3YeyPGa7vE4cAfnwW7rsrLng/edit` | `IN REVIEW (xác minh quyền & sign-off)` |
| 2 | **YouTube Playlist** (tập hợp video trình bày cá nhân của từng thành viên, **có khung webcam thấy rõ khuôn mặt**, 1080p) | `[CHỜ DÁN URL PLAYLIST YOUTUBE]` | `PENDING` |
| 3 | **Báo cáo PDF theo yêu cầu đồ án** | Liên kết tệp PDF cuối cùng: `docs/final-report/CineNova-Final-Report.pdf` (`58` trang, `3.78 MB`, SHA-256: `2ca39b8a336d9fbb04d397395b07742a624d8fd3a2426b3a439ab8e8e0f63caa`) | `IN REVIEW (PR #189)` |
| 4 | **Tự đánh giá theo 5 tiêu chí đầu tiên trong mục "Tiêu chí đánh giá"** | Xem bảng Mục 2 bên dưới (trình bày tại Mục 10.4 / Bảng 10.1 của PDF) | `REVIEW (chờ nhóm chốt %)` |
| 5 | **Nộp bài qua Google Form** | https://forms.gle/tvPxjVSTpphZaPck6 | `PENDING (sau khi đủ 1, 2, 3, 4)` |

*(Lưu ý: Hạng mục 3 chỉ yêu cầu liên kết tệp báo cáo PDF cuối cùng; mã nguồn báo cáo không phải sản phẩm nộp bắt buộc.)*

## 2. Giá trị tự đánh giá theo thang bước 10% của Google Form (5 tiêu chí đầu tiên — tổng trọng số 85%)

> *Google Form nộp bài của giảng viên chỉ cho phép chọn theo **bước 10%** (không có 95%). Tổng trọng số 5 tiêu chí đầu = `85%`, điểm quy đổi thống nhất = **`81,50 / 85`**, trùng khớp hoàn toàn với Mục 10.4 / Bảng 10.1 của PDF.*

| # | Tiêu chí (mục Tiêu chí đánh giá) | Tỷ trọng | Mức tự đánh giá | Quy đổi | Căn cứ chính & giới hạn thực tế |
| :---: | --- | :---: | :---: | :---: | --- |
| 1 | **Chức năng** | `40%` | **`100%`** | `40,00` | 5/5 luồng nghiệp vụ bắt buộc đầy đủ trên Docker Compose (`D-10` 16/16 PASS tại `8d57521`) và nghiệm thu S-08 (`R01–R08`, `A01–A04`), đủ 5 vai trò, giữ ghế nguyên tử 10p, ghế đôi, Payment Simulator, vé QR/Mailpit (6 nhóm email), tra cứu OTP, check-in, hủy vé/hoàn tiền, B-12 catalog. *Giới hạn:* Cloud Preview chạy chỉ đọc do hạ tầng miễn phí (tách sang phạm vi triển khai). |
| 2 | **Kiến trúc API, tài liệu** | `15%` | **`90%`** | `13,50` | 3 service Express SOA, MVC theo 12 module, `77` REST ops + `1` SSR route, OpenAPI 3.1 sinh từ Zod (`43` schema, `40` body bindings, `0` route drift), Swagger UI, Redocly lint, README đủ cho 3 service và 12 module. *Giới hạn (bước 10%):* đối soát response DTO mới mang tính đại diện ở các endpoint chính. |
| 3 | **Kiến trúc front-end** | `10%` | **`100%`** | `10,00` | React 19, Vite, Router Data Mode, TanStack Query v5, component tái sử dụng, Context/hooks/`useReducer` (Flux booking), React Hook Form + Zod, Tailwind/shadcn, lazy routes (`137,58 KB` gzip `<= 250 KB`), SSR đúng phạm vi trang chia sẻ `/share/movies/:id` (FCP `412 ms` vs `1.854,4 ms`). |
| 4 | **Bảo mật, kiểm thử** | `15%` | **`90%`** | `13,50` | JWT 15p + HttpOnly refresh rotation/reuse detection, `bcrypt` + HMAC-SHA384 + pepper (tương thích `scrypt`), RBAC/IDOR theo rạp, CSRF Origin, rate limit + payload 413, **HMAC raw-body (window 300s)** và **Ed25519 (TTL 60s)**, 3 role DB cô lập; 12/12 module `>= 8` pure unit case, `1.310` Vitest (B-11; S-08/S-07 ghi mốc mới hơn), `services/api` coverage `75,40/64,55/84,11/76,46%`, D-10 `16/16` E2E. *Giới hạn (bước 10%):* cần đối soát đầy đủ nhánh thành công/lỗi từng endpoint và bổ sung fuzzing `q` ở mốc nghiệm thu cuối. |
| 5 | **Giao diện, responsive** | `5%` | **`90%`** | `4,50` | Mobile-first `360/768/1280 px` (`60/60` CDP tại B-11, `93/93` checks tại S-08, `0` tràn ngang), admin tối ưu từ tablet (`>=768 px`) đúng yêu cầu, Lighthouse Desktop trang chủ `100/100/100/92`, `2.328` phép kiểm tương phản văn bản DOM đạt min `4,53:1`. *Giới hạn:* kiểm tra thủ công về label/lỗi form, `alt`, keyboard navigation và `focus-visible` sau các đợt sửa cuối chưa xác nhận đủ mọi màn hình. |

## 3. Liên kết kỹ thuật sẵn dùng khi điền biểu mẫu

- **GitHub Repository (`PUBLIC`):** `https://github.com/trnt-pyu/Cinema-Booking-System` *(repo đã công khai, không cần cấp quyền riêng cho giảng viên)*
- **Cloud Preview SPA (Vercel):** `https://cinenova-cinema-booking.vercel.app/`
- **Backend Preview (Render):** `https://cinema-booking-staging.onrender.com/`
- **Swagger UI:** `https://cinema-booking-staging.onrender.com/docs/`
- **Health Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/health`
- **Readiness Check:** `https://cinenova-cinema-booking.vercel.app/api/v1/ready`

## 4. Checklist cá nhân mỗi thành viên (trước khi bấm Gửi Form)

- [ ] **Role A — Phan Đan Thần (`24127538`, `@thandan1241`):** Tự quay video cá nhân có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Contribution Report, duyệt mức tự đánh giá 5 tiêu chí.
- [ ] **Role B — Ngô Trung Nghĩa (`19127484`, `@ntnghia1612`):** Tự quay video cá nhân (`02 - 19127484 - Ngô Trung Nghĩa`, 1080p, webcam, caption Task No., minh chứng GitHub trực tiếp), xác nhận dòng đóng góp trong Contribution Report, hoàn thiện PR #189 báo cáo cuối kỳ.
- [ ] **Role D — Trần Thị Ngọc Trâm (`24127563`, `@trnt-pyu`):** Tự quay video cá nhân/demo có webcam thấy rõ mặt, xác nhận dòng đóng góp trong Contribution Report, tập hợp các video thành viên vào 1 YouTube Playlist và dán link vào Form.
- [ ] **Xác nhận chung:** Ghi nhận đúng đóng góp lịch sử của Role C (`21126050` — Nguyễn Hoàng Anh, đã ngừng tham gia giữa kỳ) trong Contribution Report; cả 3 thành viên hiện tại thống nhất mức tự đánh giá 5 tiêu chí và nộp https://forms.gle/tvPxjVSTpphZaPck6.
