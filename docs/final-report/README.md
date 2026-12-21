# CineNova — Final PDF Report (`docs/final-report/`)

Báo cáo đồ án cuối kỳ được biên soạn từ nguồn sự thật trong repository (`upstream/main` baseline `00f2bee`, ngày `21/12/2026`) và xuất bản thành tệp PDF chuẩn A4 sẵn sàng nộp môn học.

## Sản phẩm xuất bản

| Thuộc tính | Giá trị |
| --- | --- |
| Tệp PDF | [`CineNova-Final-Report.pdf`](CineNova-Final-Report.pdf) |
| Số trang | `22` trang A4 |
| Kích thước | `3,391,354` bytes (`3.23 MB`) |
| SHA-256 | `dfe9d8672aa888a394b73376ff714d442bb71b60ecf979419601b57d2853c14c` |
| Số ảnh chụp nhúng | `20` ảnh PNG thực tế (`docs/evidence/B-11/screenshots/`, `docs/evidence/B-12/screenshots/`) |
| Baseline mã nguồn | `00f2bee1d125fb1e65f04293719618ceb051869f` (Cloud Preview: `1af7d19`) |
| Issue liên quan | [Issue #48 — `[S-06]`](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) (**giữ OPEN**) |

## Tái tạo & Kiểm thử tự động

Chạy tại thư mục gốc repository (cần Node.js 22+ và Google Chrome hoặc Microsoft Edge):

```powershell
# Biên dịch lại PDF từ data/metrics.json + templates/01..10-*.html
node docs/final-report/build-report.mjs

# Kiểm tra tính nhất quán số liệu, đủ 10 template, đủ mục #48, ảnh hợp lệ,
# không rò rỉ secret/đường dẫn máy cá nhân và kiểm chứng header/kích thước/số trang PDF
node --test docs/final-report/verify-report.mjs
```

## Cấu trúc thư mục

- `data/metrics.json` — Nguồn số liệu duy nhất đã xác minh (107 PR, 839 commit non-merge, coverage, latency, EXPLAIN, CSR/SSR, Lighthouse, CDP, B-12 dataset, 5 tiêu chí tự đánh giá đầu).
- `report.css` — Định dạng in A4, header/footer chạy trang, tiếng Việt UTF-8.
- `templates/01..10-*.html` — 10 phần nội dung bám sát đủ yêu cầu Issue `#48` và mục 4–5 của biểu mẫu nộp bài.
- `build-report.mjs` — Trình ghép HTML, nhúng ảnh base64 và xuất PDF qua headless browser.
- `verify-report.mjs` — Bộ test `node:test` kiểm chứng tự động.
- `CineNova-Final-Report.pdf` — Báo cáo cuối kỳ đã biên dịch.

## Lưu ý nguồn đề bài & hạng mục còn mở

- **Đề bài trên Google Drive (`web-project-short.pdf`):** File gốc bật `copyRequiresWriterPermission: true` (`403 cannotDownloadFile` từ Drive API); báo cáo không vượt rào quyền tải mà dùng đặc tả đã xác minh trong `docs/requirements.md`, `docs/d13-requirements-traceability.md`, `docs/roles.md`, Issue `#48` và ảnh chụp 5 tiêu chí đầu từ biểu mẫu Google Form do người dùng cung cấp.
- **Tài liệu liên quan:** [Bàn giao S-06](../evidence/S-06/final-report-handoff.md) · [Checklist nộp Google Form](../evidence/S-06/submission-form-checklist.md) · [Kịch bản demo](../evidence/S-06/demo-runbook.md).
- **Gate ngoài PR (`#48` giữ OPEN):** Quay video thành viên (có webcam thấy rõ khuôn mặt) & ghép playlist YouTube, hoàn thiện bảng tính *Project Contribution Report*, chốt % tự đánh giá của cả nhóm, nộp Google Form, xác nhận quyền repo giảng viên và ngoại lệ nhóm 3 người.
