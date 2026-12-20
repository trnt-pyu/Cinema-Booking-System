# S-05 — bug triage từ evidence Role A

Đã ghi nhận một phép đo contrast dưới ngưỡng trong trạng thái tải; đây không phải kết luận hệ thống không có lỗi. Không tạo issue hay ký thay owner. Mức độ dưới đây là đề xuất triage, không phải quyết định đã được nhóm duyệt.

| Phát hiện | Mức đề xuất / trạng thái | Issue / owner và bước tiếp |
| --- | --- | --- |
| Hộp target nhỏ ở footer, sidebar, dashboard và link phim | Chưa xác minh vi phạm toàn bộ; [phân loại từng nhóm và retest đợt 11](responsive-round8/target-size-classification.md#đợt-11--candidate-d2689fa). | #47 theo dõi QA; chưa xác minh issue riêng. Các nhóm đã đo đạt kích thước hoặc ngoại lệ spacing hình học; trạng thái khác và clipping còn mở – A/B; vòng focus được đo tại [round 12](round12/README.md). Xem nháp lịch sử bên dưới. |
| Contrast chữ trạng thái tải `/admin/cinemas` 1280 | [4F](responsive-round8/round4f-measurements.json) source `532fc48`: 14 px, weight 400, foreground `oklch(0.554 0.046 257.417)` trên `rgb(241, 245, 249)`, 4,35:1 < 4,5:1. Selector khớp `QueryState` khi `isLoading` tại `frontend/src/features/cinema/AdminCinemaPages.jsx:27` và `LoadingState` tại `frontend/src/components/common/LoadingState.jsx:7`; nền `frontend/src/layouts/DashboardLayout.jsx:64`. | Đã sửa trong PR #183 tại commit `6d835d3e2a11520428e067e0e8022437baf024de`: `text-slate-500` → `text-slate-600`; [tính toán và kiểm thử](round10/run.txt). Browser retest source `d2689fa`: **6,923:1** trên nền thực, đạt 4,5:1 cho text thường; [JSON và phương pháp](round11/README.md). Chưa xác minh issue riêng; không tạo issue trùng khi fix trực tiếp. |
| Sidebar đóng ở 360 vẫn nhận Tab | [Lượt đầu](round11/initial-closed.json) ghi box aside x âm và Tab tới link aside; chưa chụp đúng thời điểm focus. | **Đã sửa tại `ea8e7f3`** (`invisible md:visible`); [browser round 12](round12/README.md) PASS: 45 Tab + 45 Shift+Tab không vào aside đóng 360, mở menu Tab/Enter dùng được, 768/1280 sidebar hiện và Tab hoạt động. **Round 12 FAIL:** đóng bằng link hoặc nút trả activeElement về BODY. [Round 13](round13/README.md) trên `6c40dc5` PASS: cả hai cách trả focus về nút Toggle sidebar nhìn thấy; 768/1280 Tab và click link cũng PASS trong ca đã chạy. Vòng focus đạt ≥3:1 theo computed color ở các trạng thái đã đo; xem giới hạn UA `auto` tại round 12. Chưa có issue riêng; không tạo issue trùng. |
| `X-Forwarded-For` trong fixture | Cảnh báo test, chưa xác nhận lỗi production; [log unit](backend-security-unit.txt) dòng 78–90 ghi warning và case pass. | Chưa xác minh issue riêng; B/D rà proxy thực, không coi warning fixture là bug runtime. |
| Gửi email sau commit | Giới hạn/điểm cần quan sát, chưa xác nhận lỗi: [integration round 9](round9/backend-integration.txt) dòng 131,139 kiểm gửi sau commit và xử lý kết quả reset; `docs/testing.md:728,735` mô tả compensation/drain. | Chưa xác minh issue riêng; A/D kiểm delivery/compensation khi tiến trình gián đoạn nếu cần. Không suy ra mất email từ thứ tự commit. |
| `/ui-showcase` chỉ có ở test mode | `frontend/src/app/router.jsx:67` chuyển về `/` ngoài test; `frontend/src/layouts/layouts.test.js:52` dùng route này trong test. Đây là giới hạn fixture, chưa có bằng chứng lỗi production. | Chưa xác minh issue riêng; B/A chọn route thực khi QA, không dùng showcase test làm evidence production. |
| HTTPS công khai | Thiếu evidence, không phải bug đã xác nhận: [security matrix](security-matrix-3-1.md). | Chưa có/chưa xác minh – owner D xác nhận staging và TLS. |

## Nháp issue để người dùng quyết định sau khi đo

**Tiêu đề:** Kiểm tra kích thước target và spacing ở layout chung responsive.

**Bước tái hiện:** Dùng source `dcd6473bed043b3d67faa3ad50dc298b3a4c7148`, dữ liệu và route/viewport trong [round 8b](responsive-round8/README.md); đo box link footer và sidebar, sau đó đo khoảng cách với target lân cận, context inline và skip link khi focus.

**Kỳ vọng:** Target đáp ứng WCAG 2.5.8 hoặc có ngoại lệ áp dụng được xác minh; skip link có thể dùng khi focus.

**Thực tế / bằng chứng:** [JSON](responsive-round8/results.json) ghi 38/42 lượt có ít nhất một box nhỏ hơn 24 px; ví dụ footer `Tra cứu vé` 68×19 và skip link 1×1 trước focus. Chưa đo spacing hay kích thước focus; không khẳng định vi phạm. Đề xuất owner A/B cùng phân loại, sửa nếu cần và lưu retest trên candidate. Chưa xác minh issue riêng; chưa tạo issue.

## Nháp issue contrast (chưa tạo)

**Tiêu đề:** Đo lại contrast trạng thái tải Admin cinemas.

**Bước:** tại `/admin/cinemas` 1280, giữ API ở trạng thái đang tải; đo chữ trạng thái trên nền thực. **Kỳ vọng:** chữ thường đạt tối thiểu 4,5:1. **Quan sát lịch sử:** 4,35:1 tại source `532fc48`; đã sửa tại `6d835d3`, browser retest `d2689fa` đạt 6,923:1; xem [round 11](round11/README.md). Không tạo issue trùng.
