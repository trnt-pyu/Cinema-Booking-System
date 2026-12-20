# S-05 round 13 — sidebar focus retest

Source ứng dụng `6c40dc5cdb6e36b007f26a30814b833a7e1d52ff`; Chrome headless, local stack và dữ liệu synthetic. [Lệnh, môi trường, exit và cleanup](run.txt), [script](audit.mjs), [JSON chi tiết](measurements.json). Đây là kiểm thử cục bộ, không phải final release.

- **360, menu đóng — PASS:** 45 Tab và 45 Shift+Tab không vào `aside`; so với [round 12](../round12/README.md), kết quả này vẫn đạt.
- **360, menu mở, Enter `Cụm Rạp` — PASS:** điều hướng `/admin/cinemas`, sau đóng menu activeElement là `BUTTON`, aria-label `Toggle sidebar`, visible=true, focus-visible=true.
- **360, bấm `Đóng menu` — PASS:** activeElement là `BUTTON`, aria-label `Toggle sidebar`, visible=true, focus-visible=false. Phép thử xác nhận focus trên điều khiển nhìn thấy, không khẳng định vòng focus hiện sau click chuột.
- **768 và 1280 — PASS:** sidebar `visible`, rộng 256 px trong viewport; Tab vào được aside. Click `Cụm Rạp` điều hướng `/admin/cinemas`; activeElement là link `Cụm Rạp` trong aside, visible=true, focus-visible=true tại cả hai kích thước.

Các ca khôi phục focus từng FAIL ở round12 nay PASS trong môi trường và kịch bản này. Không chạy lại đo contrast hoặc toàn bộ accessibility; không suy ra WCAG AA toàn ứng dụng hay nghiệm thu release. PDF/video và Google Docs chưa có/chưa xác minh – owner bàn giao; cloud/staging HTTPS chưa xác minh – owner D. #47 giữ OPEN tới shared release acceptance.
