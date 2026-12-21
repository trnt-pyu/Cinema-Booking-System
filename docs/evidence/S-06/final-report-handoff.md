# S-06 Final Report & Submission Handover (`Part of #48`)

> **Baseline `main`:** `00f2bee1d125fb1e65f04293719618ceb051869f` (`21/12/2026`)
> **Cloud Preview (Read-only):** `1af7d19` (merge [PR #186](https://github.com/trnt-pyu/Cinema-Booking-System/pull/186))
> **Trạng thái Issue `#48`:** **OPEN** — chỉ đóng khi hoàn tất toàn bộ gate ngoài PR và sign-off của cả nhóm.

## 1. Tài liệu bàn giao chính

| Sản phẩm | Liên kết | Trạng thái |
| --- | --- | :---: |
| Báo cáo Đồ án Cuối kỳ (PDF, 22 trang) | [`docs/final-report/CineNova-Final-Report.pdf`](../../final-report/CineNova-Final-Report.pdf) | **Sẵn sàng (PR này)** |
| Hướng dẫn tái tạo & kiểm thử PDF | [`docs/final-report/README.md`](../../final-report/README.md) | **Sẵn sàng (PR này)** |
| Checklist nộp biểu mẫu Google Form & 5 tiêu chí | [`docs/evidence/S-06/submission-form-checklist.md`](submission-form-checklist.md) | **Sẵn sàng (chờ điền link/chốt %)** |
| Kịch bản demo ≤15 phút | [`docs/evidence/S-06/demo-runbook.md`](demo-runbook.md) | **Đã có kịch bản** |
| Hồ sơ bàn giao kỹ thuật Role A (merged `#181`) | [`docs/evidence/S-06/role-a/final-deliverables-checklist.md`](role-a/final-deliverables-checklist.md) | **Giữ nguyên mốc 20/12** |

## 2. Thống kê Đóng góp Đã Xác minh (`main` `00f2bee`)

- **Tổng Pull Request đã hợp nhất:** **`107`** PR
  - **Role D (`@trnt-pyu`):** `36` PR · `223` non-merge commits
  - **Role A (`@thandan1241`):** `34` PR · `82` non-merge commits (`Than`: 62, `thandan1241`: 20)
  - **Role B (`@ntnghia1612`):** `21` PR · `114` non-merge commits (`ntnghia`: 114)
  - **Role C (`@ciroz217` — đã rời nhóm, giữ attribution):** `11` PR · `415` non-merge commits (`Nguyen Hoang Anh`: 270, `HoangAnh271`: 144, `ciroz217`: 1)
  - **Bot (`app/dependabot`):** `5` PR · `5` non-merge commits
- **Tổng commit:** `1,048` (`839` non-merge + `209` merge commits).

## 3. Liên kết Triển khai & Khởi chạy Demo

| Môi trường | URL / Lệnh | Phạm vi |
| --- | --- | --- |
| **Cloud Preview SPA (Vercel Hobby)** | https://cinenova-cinema-booking.vercel.app/ | Công khai, HTTPS, **chỉ đọc** |
| **Backend Preview (Render Free)** | https://cinema-booking-staging.onrender.com/ | Công khai, HTTPS, **chỉ đọc** |
| **Swagger UI** | https://cinema-booking-staging.onrender.com/docs/ | Read-only OpenAPI 3.1 |
| **Health / Readiness** | https://cinenova-cinema-booking.vercel.app/api/v1/health | Verified |
| **Local Docker Compose** | `docker compose up --build -d --wait` → `http://localhost:5173` *(mặc định; đổi qua `FRONTEND_PORT`)* | Full 3-service + 2 PG17 DB + Mailpit + 5 luồng |

## 4. Ma trận Nghiệm thu 8 Tiêu chí Issue `#48`

| Acceptance Criterion | Owner | Trạng thái | Bằng chứng / Gate còn mở |
| --- | --- | :---: | --- |
| Báo cáo PDF đầy đủ | Role B & nhóm | **DONE (PR này)** | `CineNova-Final-Report.pdf` (22 trang, 3.23 MB, SHA-256 `dfe9d867…c14c`, `verify-report.mjs` 6/6 PASS) |
| Video demo ≤15 phút | Role D & nhóm | **OPEN** | Cần quay thực tế trên bản cuối và ghép YouTube playlist có webcam từng thành viên |
| Repository & link triển khai | Role D & nhóm | **PARTIAL** | Đã có repo + Cloud Preview/Swagger; cần xác minh quyền truy cập giảng viên |
| Docker Compose & DB nghiệm thu | Role D, B | **CI VERIFIED** | Stack 3 service, dataset B-12 `2026.12-b12.1`, D-13/E2E CI xanh |
| Bằng chứng kiểm thử hợp lệ | A, B, D | **VERIFIED** | `services/api` 75.40/64.55/84.11/76.46%, 1,310 Vitest, D-10 E2E 16/16, Lighthouse 100, 60/60 CDP |
| PR/commit & giải thích đóng góp | Cả nhóm | **PARTIAL** | Bảng 107 PR / 839 commit đã có trong PDF; cần hoàn thiện Google Sheet & sign-off cá nhân |
| Không thiếu dữ liệu, link, ảnh | Cả nhóm | **DONE (trong PDF)** | 20/20 ảnh PNG thực tế nhúng trực tiếp, kiểm tự động không broken link/secret |
| Cả nhóm xác nhận hoàn thành | Cả nhóm | **OPEN** | Chờ sign-off 3 thành viên hoạt động + xác nhận ngoại lệ nhóm 3 người + nộp Google Form |

*(Ghi chú: Theo quyết định ngày 20/12/2026 trên `#48` và PR `#187`, GitHub là nguồn tài liệu kỹ thuật chính thức; Google Docs 13 tabs không còn là gate.)*
