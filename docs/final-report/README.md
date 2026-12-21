# CineNova — Final Project Report (`docs/final-report/`)

Thư mục lưu mã nguồn và bản PDF báo cáo đồ án cuối kỳ môn *Phát triển Ứng dụng Web* (HCMUS).

## Tệp báo cáo chính thức

| Thuộc tính | Giá trị |
| --- | --- |
| Tệp PDF | [`CineNova-Final-Report.pdf`](CineNova-Final-Report.pdf) |
| Số trang | `22` trang A4 |
| Kích thước | `3,302,577` bytes (`3.15 MB`) |
| SHA-256 | `cf551e8304d3082e646a7348abc2219bfebbea0f6a5d81ab47d8cdbfab408185` |
| Số ảnh chụp nhúng | `20` ảnh PNG thực tế (`docs/evidence/B-11/screenshots/`, `docs/evidence/B-12/screenshots/`) |
| Baseline mã nguồn | `00f2bee1d125fb1e65f04293719618ceb051869f` (Cloud Preview: `1af7d19`) |

## Tái tạo & Kiểm tra tự động

Chạy tại thư mục gốc repository (yêu cầu Node.js 22+ và Google Chrome hoặc Microsoft Edge):

```powershell
# Biên dịch PDF từ data/metrics.json + templates/01..10-*.html
node docs/final-report/build-report.mjs

# Kiểm tra tự động: tổng PR/commit, đủ 10 template, đủ section kỹ thuật,
# đối soát route inventory/B-11 evidence, checksum PDF và không lộ secret/nội dung nội bộ
node --test docs/final-report/verify-report.mjs
```

## Cấu trúc thư mục

- `data/metrics.json` — Nguồn số liệu duy nhất đã đối chiếu với repository (107 PR, 839 non-merge commit, 77 REST ops + 1 SSR route, coverage, latency, EXPLAIN, CSR/SSR, Lighthouse, CDP, B-12 dataset, 5 tiêu chí tự đánh giá đầu).
- `report.css` — Định dạng in A4 phong cách báo cáo học thuật (tiếng Việt UTF-8).
- `templates/01..10-*.html` — Các phần nội dung báo cáo (trang bìa, yêu cầu, SOA/CSR-SSR, API/ERD, frontend/UI, bảo mật/kiểm thử, hiệu năng, triển khai, đóng góp/bài học, tự đánh giá/kết luận/tham khảo).
- `build-report.mjs` — Script ghép HTML, nhúng ảnh base64 và xuất PDF qua headless browser.
- `verify-report.mjs` — Bộ test `node:test` kiểm chứng tự động.
- `CineNova-Final-Report.pdf` — Bản PDF cuối cùng đã biên dịch.

## Tài liệu bàn giao liên quan

- [Bàn giao S-06 nội bộ](../evidence/S-06/final-report-handoff.md)
- [Checklist nộp biểu mẫu Google Form](../evidence/S-06/submission-form-checklist.md)
- [Kịch bản demo](../evidence/S-06/demo-runbook.md)
