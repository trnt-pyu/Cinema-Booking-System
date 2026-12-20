# S-05 round 12 — sidebar browser retest

Source ứng dụng `ea8e7f38df7ec366cfa9e36951b5402b1c397194`, Chrome headless và stack native; [lệnh, môi trường, exit và cleanup](run.txt), [script](audit.mjs), [JSON thứ tự focus và số đo](measurements.json). Tài khoản, dữ liệu seed là synthetic; email được ẩn trong ảnh. Đây là kiểm thử cục bộ, không phải final release.

- **360 đóng:** 45 Tab và 45 Shift+Tab không vào `aside` (**PASS**); từng phần tử được lưu theo thứ tự trong JSON. [Round 11](../round11/initial-closed.json) source `d2689fa` ghi 27 lượt focus ASIDE trước vá. `ea8e7f3` thêm `invisible md:visible` ([source](../../../../../frontend/src/layouts/DashboardLayout.jsx)).
- **360 mở:** Tab vào aside và Enter trên `Cụm Rạp` chuyển tới `/admin/cinemas` (**PASS**). Sau Enter, `document.activeElement` là `BODY`, không có điều khiển đang focus nhìn thấy (**FAIL**). Tương tự, sau bấm `Đóng menu`, activeElement là `BODY` (**FAIL**). BODY có box nhìn thấy nhưng không phải đích focus hữu dụng. Phần khôi phục focus cần owner A/B sửa và browser retest; không coi bản vá ẩn sidebar là sửa toàn bộ keyboard.
- **768 và 1280:** visibility `visible`, box 256 px nằm trong viewport và Tab vào aside (**PASS**). Các dãy Tab có trong JSON.

## Vòng focus

[360 đang chọn](focus-360-selected.png), [360 chưa chọn](focus-360-unselected.png), [1280 đang chọn](focus-1280-selected.png), [1280 chưa chọn](focus-1280-unselected.png). Ảnh chụp sau thao tác Tab thật, `:focus-visible` true. Trong Chrome computed outline `auto 1px`, offset `1px`; nền sidebar `oklch(0.208 0.042 265.755)` được canvas chuyển thành sRGB `15,23,43`. Tỷ lệ computed outline/nền liền kề: 360 **17,831:1** (trắng, đang chọn), **6,779:1** (144,161,185, chưa chọn); 1280 **5,730:1** (146,146,146, đang chọn), **6,386:1** (140,156,179, chưa chọn); đều >=3:1 trong phép tính này. 768 lần lượt 17,831:1 và 6,779:1. Màu được đọc khi đang focus, browser có transition; UA `outline: auto` có thể vẽ nhiều màu, nên computed contrast không phải phân tích từng pixel. Ảnh cho thấy vòng ở các trạng thái này, không chứng minh mọi trình duyệt, diện tích focus hoặc WCAG AA toàn ứng dụng. Không thay đổi source vì các phép đo này không cho thấy vòng focus không đạt.

## Giới hạn và review

Review D11 yêu cầu riêng các phép trên, kết quả khôi phục focus còn FAIL. Contrast loading và geometry `/movies`/sidebar/dashboard đã đo ở [round 11](../round11/README.md); không chạy lại perf, coverage, security hay CI. Role D báo HEAD `ea8e7f3` 7/7 workflows SUCCESS, [frontend 551/551](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50642934552/job/156267021002), [B11 Lighthouse performance/accessibility/best practices 100](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50642934552/job/156267021053) và [E2E 16 PASS](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50642934595/job/156267020686); Role A chưa tự đọc log CI, đây là attribution theo review, không phải lần chạy local. #47 giữ OPEN tới shared release acceptance. PDF/video, Google Docs chưa có/chưa xác minh – owner bàn giao; cloud/staging HTTPS chưa xác minh – owner D.

**Retest:** Điểm FAIL khôi phục focus đã sửa; xem kết quả [round13](../round13/README.md) trên source `6c40dc5`.
