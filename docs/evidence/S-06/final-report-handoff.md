# S-06 Final Report & Submission Handover (`Part of #48`)

> **Baseline `main`:** `00f2bee1d125fb1e65f04293719618ceb051869f` (`21/12/2026`)
> **Cloud Preview (Read-only):** `1af7d19` (merge [PR #186](https://github.com/trnt-pyu/Cinema-Booking-System/pull/186))
> **Trạng thái Issue `#48`:** **OPEN** — chỉ đóng sau khi hoàn tất toàn bộ sản phẩm nộp bài và sign-off chung của nhóm.

## 1. Tài liệu bàn giao chính

| Sản phẩm | Liên kết | Trạng thái |
| --- | --- | :---: |
| Báo cáo Đồ án Cuối kỳ (PDF, 58 trang) | [`docs/final-report/CineNova-Final-Report.pdf`](../../final-report/CineNova-Final-Report.pdf) | **Đang review (PR #189)** |
| Thông tin phiên bản báo cáo PDF | [`docs/final-report/README.md`](../../final-report/README.md) | **Đã đồng bộ checksum** |
| Project Contribution Report (bản của nhóm) | https://docs.google.com/spreadsheets/d/1oDnD_-jUxwlZuD5UF3x3YeyPGa7vE4cAfnwW7rsrLng/edit | **Đã tạo (chờ kiểm tra & sign-off)** |
| Checklist nộp biểu mẫu Google Form & 5 tiêu chí | [`docs/evidence/S-06/submission-form-checklist.md`](submission-form-checklist.md) | **Cập nhật theo review PR #189** |
| Kịch bản demo ≤15 phút | [`docs/evidence/S-06/demo-runbook.md`](demo-runbook.md) | **Đã có kịch bản** |
| Hồ sơ bàn giao kỹ thuật Role A (merged `#181`) | [`docs/evidence/S-06/role-a/final-deliverables-checklist.md`](role-a/final-deliverables-checklist.md) | **Giữ nguyên mốc 20/12** |

*(Mẫu gốc của giảng viên dùng để tham khảo: `https://docs.google.com/spreadsheets/d/1QmNKYdRQfenEnNSCCP6QiiE8zrneVNtaHLKDcc-Epl0/edit?usp=sharing` — không phải bản nộp của nhóm.)*

## 2. Thống kê Đóng góp Đã Xác minh (`main` `00f2bee`)

- **Tổng Pull Request đã hợp nhất:** **`107`** PR (`102` từ thành viên + `5` từ `dependabot[bot]`)
  - **Role D — Trần Thị Ngọc Trâm (`24127563`, `@trnt-pyu`):** `36` PR · `223` non-merge commits
  - **Role A — Phan Đan Thần (`24127538`, `@thandan1241`):** `34` PR · `82` non-merge commits (`Than`: 62, `thandan1241`: 20)
  - **Role B — Ngô Trung Nghĩa (`19127484`, `@ntnghia1612`):** `21` PR · `114` non-merge commits (`ntnghia`: 114)
  - **Role C — Nguyễn Hoàng Anh (`21126050`, `@ciroz217` — đóng góp lịch sử, đã ngừng tham gia giữa kỳ):** `11` PR · `415` non-merge commits (`Nguyen Hoang Anh`: 270, `HoangAnh271`: 144, `ciroz217`: 1)
  - **Bot (`app/dependabot`):** `5` PR · `5` non-merge commits
- **Tổng commit:** `1,048` (`839` non-merge + `209` merge commits).

## 3. Liên kết Triển khai & Khởi chạy Demo

| Môi trường | URL / Lệnh | Phạm vi |
| --- | --- | --- |
| **GitHub Repository (`PUBLIC`)** | https://github.com/trnt-pyu/Cinema-Booking-System | Công khai — không cần cấp quyền riêng cho giảng viên |
| **Cloud Preview SPA (Vercel Hobby)** | https://cinenova-cinema-booking.vercel.app/ | Công khai, HTTPS, **chỉ đọc** |
| **Backend Preview (Render Free)** | https://cinema-booking-staging.onrender.com/ | Công khai, HTTPS, **chỉ đọc** |
| **Swagger UI** | https://cinema-booking-staging.onrender.com/docs/ | Read-only OpenAPI 3.1 |
| **Health Check** | https://cinenova-cinema-booking.vercel.app/api/v1/health | Verified |
| **Readiness Check** | https://cinenova-cinema-booking.vercel.app/api/v1/ready | Verified |
| **Local Docker Compose** | `docker compose up --build -d --wait` → `http://localhost:5173` *(mặc định; đổi qua `FRONTEND_PORT`)* | Full 3-service + 2 PG17 DB (`cinema_dev` tách role Core/Payment + `cinema_notification`) + Mailpit + 5 luồng |

## 4. Ma trận Nghiệm thu 8 Tiêu chí Issue `#48`

| Acceptance Criterion | Owner | Trạng thái | Bằng chứng / Gate còn mở |
| --- | --- | :---: | --- |
| Báo cáo PDF đầy đủ | Role B & nhóm | **IN REVIEW (PR #189)** | `CineNova-Final-Report.pdf` (`58` trang, `3.78 MB`, SHA-256 `2ca39b8a…3caa`); đã hoàn thiện logo HCMUS, đóng khung toàn bộ bảng/hình/code, chuẩn hóa Mục lục 2 trang, đồng bộ mục 10.4 thang bước 10% (`81,50/85`), chuẩn hóa thuật ngữ kỹ thuật và kiểm trực quan đủ 58/58 trang |
| Video trình bày cá nhân & Playlist | Cả nhóm | **OPEN** | Mỗi thành viên tự quay video cá nhân (có webcam thấy rõ mặt); tập hợp các video vào 1 YouTube Playlist (không phải ghép thành 1 video) |
| Repository & link triển khai | Role D & nhóm | **DONE (Public)** | Repo `PUBLIC` + Cloud Preview/Swagger/Health/Readiness HTTPS |
| Docker Compose & DB nghiệm thu | Role D, B | **CI VERIFIED** | Stack 3 service, 2 PG 17 (`db/cinema_dev` tách role `core`/`payment` + `notification-db/cinema_notification`), dataset B-12 `2026.12-b12.1`, D-13/E2E CI xanh |
| Bằng chứng kiểm thử hợp lệ | A, B, D | **VERIFIED** | `services/api` `75.40/64.55/84.11/76.46%`, `1,310` Vitest (B-11; S-08/S-07 ghi nhận mốc mới hơn), D-10 E2E `16/16` (`8d57521`), Lighthouse `100` (trang chủ), `60/60` CDP (B-11) / `93/93` checks (S-08) |
| PR/commit & giải thích đóng góp | Cả nhóm | **PARTIAL** | Đã đối chiếu bảng 107 PR / 839 commit; chờ rà soát & sign-off trên Contribution Report chính thức |
| Không thiếu dữ liệu, link, ảnh | Cả nhóm | **IN REVIEW** | Đã bổ sung ảnh đăng ký/OTP, tra cứu Guest OTP, hủy/hoàn tiền và quản trị rạp/phòng/ghế vào PDF; giữ `IN REVIEW` cho đến khi chốt review cuối PR #189 |
| Cả nhóm xác nhận hoàn thành | Cả nhóm | **OPEN** | Chờ duyệt Contribution Report, xác nhận mức tự đánh giá theo thang bước 10% (`81,50 / 85`), hoàn tất YouTube Playlist và nộp Google Form |

## 5. Bước tiếp theo trước khi đóng `#48`

1. Cả nhóm rà soát lại PDF cuối cùng (`58` trang) và xác nhận mức tự đánh giá theo thang bước 10% (`81,50 / 85` cho 5 tiêu chí đầu tiên) tại [submission-form-checklist.md](submission-form-checklist.md).
2. Mỗi thành viên tự quay video cá nhân có webcam, tập hợp thành 1 YouTube Playlist, kiểm tra quyền xem & nội dung Contribution Report và nộp Google Form (`https://forms.gle/tvPxjVSTpphZaPck6`).
3. Chỉ đóng Issue `#48` sau khi đủ toàn bộ hồ sơ nộp bài và có sign-off của cả 3 thành viên hoạt động.
