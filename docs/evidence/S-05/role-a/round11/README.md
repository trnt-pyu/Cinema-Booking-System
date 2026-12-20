# S-05 round 11 — browser retest native

Source ứng dụng `d2689faf8949fcb8a1e973cbd4858362c82e2d6f`; sửa `LoadingState` tại `6d835d3e2a11520428e067e0e8022437baf024de`. Môi trường và kết quả từng lệnh: [run.txt](run.txt); phép đo đầy đủ: [measurements.json](measurements.json); mã tái lập: [audit.mjs](audit.mjs). Các tài khoản và dữ liệu là synthetic. Các ảnh được chụp trong Chrome; menu Admin tại 360 được mở, ảnh dashboard đóng menu lấy từ lượt đầu.

## Loading /admin/cinemas

[Ảnh 1280](admin-cinemas-loading-1280.png): đăng nhập admin, dùng `page.route` giữ request danh sách `/api/v1/cinemas?...` đang chờ; không thay response. Chrome computed style cho chữ 14px weight 400: foreground `oklch(0.446 0.043 257.281)` → sRGB `69,85,108`; nền opaque gần nhất `oklch(0.968 0.007 247.896)` → `241,245,249`. Canvas 1px đọc sRGB từ màu computed, sau đó tính relative luminance và contrast: **6,923:1**, đạt ngưỡng 4,5:1 cho chữ thường ở trạng thái này. Clone DOM tạm đổi sang `text-slate-500` trên cùng nền: `98,116,142`, **4,349:1**; đây là so sánh token trong browser hiện tại, không phải chạy lại commit cũ. Không sửa source hoặc lưu clone.

## Target và focus

[Bảng kết luận theo từng viewport và nhóm](../responsive-round8/target-size-classification.md#đợt-11--candidate-d2689fa). [Movies 360](movies-360.png), [768](movies-768.png), [1280](movies-1280.png); [Admin 360 menu mở](admin-360.png), [360 menu đóng](admin-360-closed.png), [768](admin-768.png), [1280](admin-1280.png). Dashboard 360 đo ở [initial-closed.json](initial-closed.json), vì menu mở che dashboard. Các bản ghi là hình học DOM tại trạng thái chụp, không bao quát filter, phân trang hay mọi trạng thái.

Sau Tab, sidebar link đang chọn có chữ trắng trên `rgb(21,93,252)`, **5,246:1**; các link điều hướng không chọn có `rgb(144,161,185)` trên `rgb(15,23,43)`, **6,779:1**. Các giá trị được đọc qua canvas từ computed style khi focus, không đo icon, hover hoặc mọi trang. `:focus-visible` true và computed outline `auto 1px` được ghi trong JSON; chưa đo độ tương phản, diện tích và khả năng nhìn thấy thực tế của vòng focus. Lượt đầu, tại 360 sidebar đóng, hộp aside ở tọa độ x âm nhưng Tab vẫn đưa focus vào các link aside ([initial-closed.json](initial-closed.json)); đây là kết quả trước vá. [Round 12](../round12/README.md) retest `ea8e7f3`: Tab đóng PASS; đóng bằng nút hoặc link FAIL khôi phục focus, activeElement là BODY. Vòng focus đã được chụp và đo trong các trạng thái nêu ở round 12.

Không tuyên bố toàn WCAG AA, toàn bộ ứng dụng hay toàn bộ #47 đã đạt. Google Docs tab chưa có/chưa xác minh – owner phụ trách tài liệu; cloud/staging HTTPS chưa xác minh – owner D; PDF/video chưa có/chưa xác minh – owner bàn giao tương ứng.
