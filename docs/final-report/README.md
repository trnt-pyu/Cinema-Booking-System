# CineNova — Final Project Report (LaTeX / Overleaf)

Thư mục lưu toàn bộ mã nguồn **XeLaTeX** (tương thích Overleaf và Tectonic) cùng bản PDF báo cáo đồ án cuối kỳ môn *Phát triển Ứng dụng Web* (HCMUS). Pipeline HTML/CSS cũ đã được thay thế hoàn toàn bằng một nguồn LaTeX duy nhất.

## Tệp báo cáo chính thức

| Thuộc tính | Giá trị |
| --- | --- |
| Tệp PDF | [`CineNova-Final-Report.pdf`](CineNova-Final-Report.pdf) |
| Số trang | `35` trang A4 (`5` trang đầu đánh số La Mã + `30` trang nội dung) |
| Kích thước | `2,912,207` bytes (`2.78 MB`) |
| SHA-256 | `3c62396d649f4033b5a774ac9c2d8cc9c2fd419e3e2d6853e761f5f8615130a1` |
| Trình biên dịch | Tectonic `0.17.0` (XeTeX engine; tương thích Overleaf `XeLaTeX`) |
| Baseline đối chiếu | `00f2bee1d125fb1e65f04293719618ceb051869f` (Cloud Preview: `1af7d19`) |

## Hướng dẫn biên dịch

### 1. Trên máy local (Tectonic hoặc XeLaTeX)

```powershell
# Chạy từ thư mục gốc repository (tự động phát hiện tectonic hoặc xelatex)
node docs/final-report/build-report.mjs

# Hoặc chạy trực tiếp trong docs/final-report/
tectonic main.tex
# (hoặc: xelatex main.tex && xelatex main.tex)
```

### 2. Trên Overleaf

1. Tải toàn bộ thư mục `docs/final-report/` (giữ nguyên `main.tex`, `preamble.tex`, `chapters/`) và các ảnh được tham chiếu trong `docs/evidence/B-11/screenshots/` và `docs/evidence/B-12/screenshots/` theo đúng đường dẫn tương đối (`../evidence/`).
2. Trong *Menu → Settings → Compiler*, chọn **`XeLaTeX`** và *Main document* là `main.tex`.
3. Nhấn *Recompile*. Không cần biến môi trường hay secrets.

## Kiểm tra tự động

```powershell
node --test docs/final-report/verify-report.mjs
```

Bộ kiểm tra xác minh:
- Không còn pipeline HTML dư thừa (`templates/`, `report.css`).
- Đủ 12 tệp `.tex` được `\input` trong `main.tex`.
- Mọi ảnh `\includegraphics` tồn tại, hợp lệ và nằm trong `docs/evidence/`.
- Toàn bộ tham chiếu `\ref{...}` đều có `\label{...}` tương ứng.
- Không lộ secrets, đường dẫn máy cá nhân, placeholder hay cụm từ quản lý nội bộ trong PDF/LaTeX.
- Checksum SHA-256 và dung lượng PDF khớp với tài liệu bàn giao; số liệu `metrics.json` khớp `backend/scripts/d13-route-inventory.mjs` và JSON minh chứng B-11.

## Cấu trúc thư mục

- `main.tex`, `preamble.tex` — Tài liệu gốc XeLaTeX, cấu hình font tiếng Việt (`Times New Roman` / fallback `TeX Gyre Termes`), TikZ, `booktabs`, `listings`, `hyperref`.
- `chapters/00-cover-frontmatter.tex` — Trang bìa chuẩn học thuật, mục lục tự động, danh mục hình/bảng/từ viết tắt.
- `chapters/01-requirements.tex` … `chapters/11-references.tex` — 10 chương nội dung chính kèm Tài liệu tham khảo và toàn bộ sơ đồ vector TikZ (Use Case UML, SOA, Sequence `alt`, State Machine, Crow's Foot ERD, Component Hierarchy, Flux, Docker Compose, CI/CD).
- `data/metrics.json` — Nguồn số liệu đối chiếu tự động cho `verify-report.mjs`.
- `build-report.mjs`, `verify-report.mjs` — Script biên dịch & kiểm tra tự động.
- `CineNova-Final-Report.pdf` — Bản PDF cuối cùng được biên dịch từ `main.tex`.

## Tài liệu bàn giao liên quan

- [Bàn giao S-06 nội bộ](../evidence/S-06/final-report-handoff.md)
- [Checklist nộp biểu mẫu Google Form](../evidence/S-06/submission-form-checklist.md)
- [Kịch bản demo](../evidence/S-06/demo-runbook.md)
