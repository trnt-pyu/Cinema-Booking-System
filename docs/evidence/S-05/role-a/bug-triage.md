# S-05 — bug triage từ evidence Role A

Chưa phát hiện lỗi nghiêm trọng được xác nhận trong evidence đã đọc; đây không phải kết luận hệ thống không có lỗi. Không tạo issue hay ký thay owner. Mức độ dưới đây là đề xuất triage, không phải quyết định đã được nhóm duyệt.

| Phát hiện | Mức đề xuất / trạng thái | Issue / owner và bước tiếp |
| --- | --- | --- |
| Hộp target nhỏ ở footer, sidebar, dashboard và link phim | Chưa xác minh vi phạm; mức chưa xác định. [Phân loại từng nhóm](responsive-round8/target-size-classification.md), [JSON](responsive-round8/results.json) | #47 theo dõi QA; chưa xác minh issue riêng. Shared A/B đo focus/spacing/context và sửa nếu xác nhận, retest. Xem nháp bên dưới. |
| `X-Forwarded-For` trong fixture | Cảnh báo test, chưa xác nhận lỗi production; [log unit](backend-security-unit.txt) dòng 78–90 ghi warning và case pass. | Chưa xác minh issue riêng; B/D rà proxy thực, không coi warning fixture là bug runtime. |
| Gửi email sau commit | Giới hạn/điểm cần quan sát, chưa xác nhận lỗi: [integration round 9](round9/backend-integration.txt) dòng 131,139 kiểm gửi sau commit và xử lý kết quả reset; `docs/testing.md:728,735` mô tả compensation/drain. | Chưa xác minh issue riêng; A/D kiểm delivery/compensation khi tiến trình gián đoạn nếu cần. Không suy ra mất email từ thứ tự commit. |
| `/ui-showcase` chỉ có ở test mode | `frontend/src/app/router.jsx:67` chuyển về `/` ngoài test; `frontend/src/layouts/layouts.test.js:52` dùng route này trong test. Đây là giới hạn fixture, chưa có bằng chứng lỗi production. | Chưa xác minh issue riêng; B/A chọn route thực khi QA, không dùng showcase test làm evidence production. |
| HTTPS công khai | Thiếu evidence, không phải bug đã xác nhận: [security matrix](security-matrix-3-1.md). | Chưa có/chưa xác minh – owner D xác nhận staging và TLS. |

## Nháp issue để người dùng quyết định sau khi đo

**Tiêu đề:** Kiểm tra kích thước target và spacing ở layout chung responsive.

**Bước tái hiện:** Dùng source `dcd6473bed043b3d67faa3ad50dc298b3a4c7148`, dữ liệu và route/viewport trong [round 8b](responsive-round8/README.md); đo box link footer và sidebar, sau đó đo khoảng cách với target lân cận, context inline và skip link khi focus.

**Kỳ vọng:** Target đáp ứng WCAG 2.5.8 hoặc có ngoại lệ áp dụng được xác minh; skip link có thể dùng khi focus.

**Thực tế / bằng chứng:** [JSON](responsive-round8/results.json) ghi 38/42 lượt có ít nhất một box nhỏ hơn 24 px; ví dụ footer `Tra cứu vé` 68×19 và skip link 1×1 trước focus. Chưa đo spacing hay kích thước focus; không khẳng định vi phạm. Đề xuất owner A/B cùng phân loại, sửa nếu cần và lưu retest trên candidate. Chưa xác minh issue riêng; chưa tạo issue.
