# S-05 — responsive và accessibility vòng 8b

Ngày 20/12/2026, Chrome headless, HTTP local, dữ liệu seed tổng hợp, backend PostgreSQL 17 thực. Source ứng dụng chạy `dcd6473bed043b3d67faa3ad50dc298b3a4c7148` từ [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179); mốc tài liệu lịch sử #183 là `c850692bf845e283e5cb2c09dcaa4b4231118fec`; HEAD trước sửa là `9786015`. Backend tree hai SHA giống nhau; frontend khác ba file: `BookingDetailPage.jsx`, `BookingHistoryPage.jsx`, `BookingPages.test.jsx`. Vì vậy đây là evidence ứng dụng ở SHA chạy, **không phải đo HEAD #183**, đặc biệt không chuyển kết luận về hai trang Account sang source #183. Lần thử trước không chạy browser do thiếu `compression`; nay đã cài dependency trong bản sao tạm.

[JSON](results.json) ghi 42 lượt: 14 route (6 public, Profile, History và 6 Admin) × 360/768/1280. Tất cả tới pathname dự kiến; không có overflow document theo phép `scrollWidth > clientWidth`; 0 input/select/textarea hiển thị thiếu cả label liên kết, aria-label và aria-labelledby; 0 ảnh hiển thị thiếu thuộc tính alt. Không kiểm nội dung hay chất lượng nhãn/alt. Ảnh mẫu: [Home](home-1280.png), [Movies](movies-1280.png), [Admin](admin-1280.png), [Admin Movies](admin-movies-1280.png). Script lưu [tại đây](audit-round8b.mjs), dựa vào ý tưởng quét từ [S-03 run4](../../../S-03/role-a/responsive/run4/audit.mjs), không phải cùng bộ case.

38/42 lượt có ít nhất một hộp điều khiển nhỏ hơn 24 px theo phép đo thô. Ví dụ 360 Profile trong JSON gồm skip link 1×1 khi chưa focus và nhiều link footer cao 17–19 px; footer/skip link là layout chung, phối hợp A/B. Bộ quét không đo spacing, target tương đương hoặc ngữ cảnh inline; các ngoại lệ WCAG 2.5.8 phải được xét theo từng trường hợp. Không thể coi 38 lượt là 38 vi phạm hoặc tự miễn trừ. Những target khác được liệt kê theo từng route/viewport trong JSON; cần triage và xác minh thủ công theo owner/shared.

Script chỉ Tab tới phần tử đầu trong main rồi ghi outline/box-shadow, không xác minh toàn bộ thứ tự bàn phím, focus thật hiển thị ở mọi trạng thái, hay contrast chữ/ảnh. Chưa thực hiện audit contrast WCAG AA, screen reader, states/error/confirm toàn diện, VND và múi giờ; Lighthouse không thay thế các phép kiểm này. Không có kết luận PASS WCAG, không có bug nghiêm trọng mới được xác nhận. Lần này không chạy lại coverage, API timings, security matrix, EXPLAIN, Lighthouse hoặc CI: xem provenance và giới hạn từng mục tại [ma trận #47](../acceptance-matrix.md). Đồng bộ Google Docs và sign-off chung chưa xác minh – owner A/B/D; Google Docs không còn là gate; public HTTPS/cloud chưa xác minh – owner D; Project links và CI cuối chưa xác minh – owner A. Không đóng #47 chỉ từ evidence này.

## Đợt 4F — đo lại một phần (2026-12-20)

Chạy source #179 `532fc48`/HEAD `b946f7b`, không phải HEAD #183 trước sửa `9786015`; `git diff 532fc48 HEAD -- frontend backend shared e2e` ở #183 khác Account Detail/History/tests và E2E fixtures. PostgreSQL/Mailpit và services native, Chrome headless HTTP local. [Đo](round4f-measurements.json), [script](round4f-audit.mjs), [spacing](round4f-spacing.json), [script spacing](round4f-spacing.mjs). Màu CSS được chuyển qua canvas Chrome trước tính luminance; text trên ảnh/gradient, nền alpha và nội dung chưa tải không được chứng minh. Lượt đầu parse `oklch` sai, vô hiệu; số dưới đây chỉ từ lượt sửa.

- Skip link public khi focus: **221,98 × 48 px** ở cả 360/768/1280. Ô `firstLinkFocused` của Admin là link đầu, không phải skip link; không dùng số đó cho skip link.
- Footer trên sáu route public × ba viewport: 5 target dưới 24 px mỗi lượt; vòng tròn bán kính 12 px quanh tâm không giao target khác hoặc vòng 24 px của target nhỏ khác. Đây là kiểm hình học trạng thái đã tải, không đánh giá ngoại lệ inline hay mọi route/state. Link phim và các nhóm sidebar/dashboard còn giới hạn cần đo/retest theo bảng phân loại.
- Quét text chọn lọc tại 14 route × 3 viewport; duy nhất trường hợp dưới ngưỡng được lưu là `/admin/cinemas` 1280, `main.flex-1.p-4:nth-child(2) > div.space-y-5:nth-child(1) > div.flex.flex-col:nth-child(3) > p.text-sm:nth-child(2)`, **4,35:1** so với 4,5:1. Không suy 41 lượt còn lại PASS: script không lưu số phần tử hợp lệ và bỏ qua màu alpha/nền ảnh; Admin/showtimes có lượt nội dung chưa tải. Chưa đo contrast viền/focus, hoặc toàn bộ trạng thái; không kết luận WCAG AA.

Không chạy lại CI; không thay thế B11 hay nghiệm thu #47. Google Docs không còn là gate; đồng bộ tab chưa xác minh. HTTPS/cloud chưa có – owner D.

Phát hiện 4F khớp trạng thái tải dùng `LoadingState`; xem [triage](../bug-triage.md) để biết sửa token và giới hạn retest.

Review D10 yêu cầu browser retest trên candidate sau commit `6d835d3`, cùng phép đo target `/movies` sau tải đủ và sidebar/dashboard. Các kết quả 4F không thay thế các phép đo đó. Trạng thái và owner xem [triage](../bug-triage.md), [phân loại](target-size-classification.md) và [ma trận nghiệm thu](../acceptance-matrix.md).

Đợt 11 đã retest candidate `d2689fa`: [phương pháp, số đo và ảnh](../round11/README.md); [phân loại target](target-size-classification.md#đợt-11--candidate-d2689fa).

Đợt 12 retest sidebar trên `ea8e7f3`: [kết quả và ảnh focus](../round12/README.md). Tab khi đóng PASS; focus sau đóng bằng nút hoặc link FAIL. Geometry đợt 11 vẫn là kết quả đo trên `d2689fa`.
