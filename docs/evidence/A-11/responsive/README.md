# Evidence responsive issue #117

**Lượt lịch sử ngày 2026-12-16 (đã gồm PR #178, S-08): 60/60 phép đo đạt, 20 phép đo mỗi viewport.** Log `e2e-117-responsive-log.json` và 9 ảnh PNG trong thư mục này đều là kết quả của lần chạy này; không còn số liệu hay ảnh nào lấy từ trước #178.

**Môi trường:** cây mã là nhánh `fix/A-11-back-link-evidence-117` ở commit `97f3de1` (đã chứa `main` `3ba43d4` và sửa liên kết quay lại 24px). Stack tạm trên Linux: PostgreSQL 17 trong Docker (DB mới, đã chạy migration), Core Express `localhost:3010`, Payment Service `localhost:3011`, Vite dev server `localhost:5173` (proxy `/api` và `/api/v1/payments`), Chrome headless qua Playwright. Dữ liệu tổng hợp: một Customer `e2e.customer@example.test` và một booking mã `E2E-` được tạo bằng `docs/evidence/A-16/browser/seed-e2e.mjs` và `seed-booking.mjs`; khóa dịch vụ và secret sinh tạm, không lưu vào repo. Mỗi viewport dùng context mới, timezone trình duyệt UTC. Sau khi chạy, mọi tiến trình và container tạm đã được dừng và xóa. Không xác nhận commit của từng service riêng lẻ ngoài commit của cây mã nói trên.

**Cách chạy lại:** seed như trên, khởi động Core, Payment và Vite, rồi `OUT=<thư mục> R117_BASE=http://localhost:5173 node e2e-117-responsive.mjs` (cần gói `playwright`; mặc định `R117_BASE`, `R117_EMAIL`, `R117_PASSWORD` là `http://localhost:5173`, `e2e.customer@example.test` và mật khẩu synthetic của fixture). Chạy lặp nhiều lần liên tiếp có thể gặp 429 ở đăng nhập do hạn mức của Core (15 phút); khi đó khởi động lại Core local rồi chạy lại.

## Thay đổi của script so với lần trước

Các giới hạn đã ghi ở lần trước nay đã được xử lý trong cùng lần chạy lại để log khớp với script:
- Địa chỉ trang và tài khoản đọc từ biến môi trường (`R117_BASE`, `R117_EMAIL`, `R117_PASSWORD`), không còn gán cứng.
- Phép đo `detail: Intl VND` so với `totalAmountVnd` lấy từ phản hồi API chi tiết booking, không còn giả định 90.000 VND.
- Phép đo kích thước mục tiêu gồm cả `select`, `[role="button"]` và `[role="combobox"]` ngoài `a`, `button`, `input`. Lưu ý: số mục tiêu đo được là 3 (History), 2 (Detail), 3 (dialog) mỗi viewport; script không xác nhận rằng trang có `select`, chỉ bảo đảm nếu có thì được đo.
- Script kiểm tra số phép đo mỗi viewport phải đúng bằng `EXPECTED_CHECKS_PER_VIEWPORT = 20`; thiếu hoặc thừa sẽ thêm một phép đo thất bại `execution: check count`.
- Bàn phím: thêm Shift+Tab quay lại phần tử trước, kích hoạt nút "Hủy đặt vé" bằng Enter để mở dialog, và kiểm tra phần tử đang focus không nằm dưới header dính.
- Trước khi chụp ảnh Detail, script cuộn về đầu trang nên header dính không còn che nội dung (xem `117-detail-360.png`).
- Script vẫn không bấm "Xác nhận hủy" và chặn mọi `POST .../cancel`; phép đo `safety: no POST /cancel` đạt ở cả ba viewport.

## Kết quả (360×740, 768×1024, 1280×800)

| Kiểm tra | 360 | 768 | 1280 |
|---|---|---|---|
| History: không tràn ngang | PASS | PASS | PASS |
| History: title và h1 | PASS | PASS | PASS |
| History: target ≥ 24×24 px | PASS | PASS | PASS |
| Detail: không tràn ngang | PASS | PASS | PASS |
| Detail: title và h1 | PASS | PASS | PASS |
| Detail: target ≥ 24×24 px | PASS | PASS | PASS |
| Detail: Intl VND, so với số tiền API | PASS | PASS | PASS |
| Detail: giờ theo API, Asia/Ho_Chi_Minh | PASS | PASS | PASS |
| Tab tới nút Hủy đặt vé | PASS | PASS | PASS |
| Focus nhìn thấy theo computed style | PASS | PASS | PASS |
| Focus không bị header dính che | PASS | PASS | PASS |
| Shift+Tab quay lại phần tử trước | PASS | PASS | PASS |
| Enter mở dialog hủy | PASS | PASS | PASS |
| Dialog: không tràn ngang | PASS | PASS | PASS |
| Dialog: target ≥ 24×24 px | PASS | PASS | PASS |
| Dialog nằm trong viewport, nút hiển thị | PASS | PASS | PASS |
| Dialog có tên truy cập | PASS | PASS | PASS |
| Focus trong dialog và Tab xoay vòng | PASS | PASS | PASS |
| Escape đóng dialog và trả focus | PASS | PASS | PASS |
| Không có POST /cancel | PASS | PASS | PASS |

Tiêu đề trang đo được là "CineNova – Đặt vé xem phim" và h1 History là "Vé của tôi", khớp giao diện sau #178.

## Ảnh full-page

`117-history-{360,768,1280}.png`, `117-detail-{360,768,1280}.png`, `117-cancel-dialog-{360,768,1280}.png`. Ảnh được chụp lại trong lần chạy này; đã xem `117-detail-360.png`: hiện header và footer CineNova, không bị header che nội dung, số tiền "90.000 ₫" và giờ "20:45 · 19/12/2026".

## Lịch sử

Lần đạt 51/51 ngày 2026-12-13 chạy trước #178 (khi liên kết quay lại đo được 143,16 × 19 px, thấp hơn 24px, rồi đã sửa bằng `inline-flex min-h-6 items-center` kèm test `BookingPages.test.jsx`). Kết quả đó không còn được dùng làm nghiệm thu.

## Contrast và accessibility (2026-12-17)

Chạy `contrast-117.mjs` trên cùng cây mã, với PostgreSQL 17, Core `3020`, Payment `3021`, Vite `5174` và Chrome headless; dữ liệu và khóa tổng hợp, Playwright cài ngoài repo. Đăng nhập và mở booking `E2E-` như lượt responsive; không bấm «Xác nhận hủy», mọi `POST /cancel` đều bị chặn, số lần chặn là **0** ở mỗi viewport. Log chi tiết: [contrast-117-log.json](contrast-117-log.json). Cách chạy: `R117_PLAYWRIGHT_DIR=<thư mục chứa playwright> R117_BASE=http://localhost:5174 node docs/evidence/A-11/responsive/contrast-117.mjs` (có thể đặt `OUT`, `R117_EMAIL`, `R117_PASSWORD`).

Bảng đếm node văn bản trong `main` hoặc dialog; cột focus đếm các phần tử đi tới bằng Tab trong phạm vi tương ứng. Ngưỡng AA là 4,5:1, hoặc 3:1 cho chữ lớn; outline so với nền kế bên dùng ngưỡng 3:1. Dấu — nghĩa là không có thất bại đo được (nếu có, log ghi selector, chữ và tỷ lệ).

| Viewport | Trang | Văn bản đo được / tổng | Focus đo được / tổng | Thất bại (selector / chữ / tỷ lệ) | Không đo được (chữ / focus) |
|---|---|---:|---:|---|---:|
| 360×740 | History | 25/25 | 2/3 | — | 0 / 1 |
| 360×740 | Detail | 26/26 | 1/2 | — | 0 / 1 |
| 360×740 | Dialog | 4/4 | 3/3 | — | 0 / 0 |
| 768×1024 | History | 25/25 | 2/3 | — | 0 / 1 |
| 768×1024 | Detail | 26/26 | 1/2 | — | 0 / 1 |
| 768×1024 | Dialog | 4/4 | 3/3 | — | 0 / 0 |
| 1280×800 | History | 25/25 | 2/3 | — | 0 / 1 |
| 1280×800 | Detail | 26/26 | 1/2 | — | 0 / 1 |
| 1280×800 | Dialog | 4/4 | 3/3 | — | 0 / 0 |

Outline `auto` do Chrome vẽ ở select History và liên kết quay lại Detail được ghi là không đo được; các outline còn lại đạt từ 4,771:1 đến 10,357:1. Nền được ghép qua các tổ tiên đến màu đục; ảnh/gradient, opacity nhóm, filter hoặc blend không được suy đoán. Màu CSS hiện đại được Chrome chuyển sang sRGB; phép đo focus dùng nền của phần tử cha, không lấy mẫu pixel xung quanh. Đây là phép đo tự động có giới hạn, không thay thế kiểm tra trực quan focus.

Mỗi trạng thái có `html lang="vi"`, một `h1`, và một `img` có thuộc tính `alt`. Không có nút/liên kết **được đưa vào cây accessibility** nào thiếu tên. Các phần tử bị ẩn khỏi cây đó được ghi riêng là không xác định tên: 9 ở History/Detail tại 360 và 768, 4 tại 1280, và 20 khi dialog mở (bao gồm trang phía sau); không tính chúng là đạt. Chưa thử trình đọc màn hình hay Lighthouse, và kết quả này không chứng minh tuân thủ WCAG đầy đủ.

## Đối chiếu tiêu chí #117 với bằng chứng khác (2026-12-17)

Mục này trả lời review Role D trên `2c30544`. **Cây mã:** `git diff 97f3de1 2c30544 -- frontend backend` rỗng, nên lượt đo responsive và contrast áp dụng cho cùng mã nguồn ở `2c30544`; so với `main` `8d57521` (đã có #99), `frontend/` và `backend/` chỉ khác ở `BookingDetailPage.jsx` và `BookingPages.test.jsx` của chính PR này, còn #99 không đổi mã frontend hay backend.

| Tiêu chí #117 | Bằng chứng | Chạy trên mã nào | Ghi chú |
| --- | --- | --- | --- |
| Lịch sử và chi tiết đúng chủ sở hữu, Customer khác nhận 404 | [A-16 browser](../../A-16/browser/README.md) lượt 3: IDOR 7 kiểm tra (HTTP thật), `117-other-customer-404-1280.png`; PostgreSQL `booking.history-check.mjs` | `ec6c149` và các commit A-16 trên trình duyệt; test PostgreSQL chạy lại trên `8d57521` | Đã merge qua #158/#170. Chưa chạy lại trình duyệt trên giao diện CineNova sau #178. |
| Hủy thành công, 200 sau khi Payment hoàn tiền thật | A-16 lượt 2: `117-cancel-success-1280.png`, `117-detail-refunded-1280.png`; tải lại vẫn "Đã hủy" và "Đã hoàn tiền" | như trên | Trước #178. |
| `refund_pending` (202), tải lại khi đang chờ | A-16 lượt 3: `117-refund-pending-202-1280.png`, `117-detail-during-pending-1280.png`, `117-detail-after-recovery-1280.png`; sau đó DTO có `cancellation.status` | như trên | Gián đoạn do proxy cắt trước khi tới Payment. Kiểu "Payment đã hoàn tiền nhưng response mất" chỉ có test PostgreSQL (`booking.cancellation-check.mjs`, Role C), chưa chạy trong trình duyệt. |
| Lỗi 503 của Core, bấm đúp xác nhận chỉ gửi 1 request, hộp thoại giữ mở | A-16 lượt 1 ([e2e-117-log.json](../../A-16/browser/e2e-117-log.json)) | `ec6c149` | Trình duyệt thật, API thật. |
| Phục hồi phiên sau khi tải lại, phiên bị thu hồi hoặc hết hạn | [A-11 session-recovery](../session-recovery/README.md), [A-16 lượt 2 (#111)](../../A-16/browser/README.md), `auth.restore.test.jsx` | như trên | Cờ `Secure` cần Role D xác nhận trên HTTPS staging. |
| Responsive 360/768/1280, mục tiêu nhấn 24 px, bàn phím | mục đầu của README này: 60/60 | `97f3de1`, UI CineNova sau #178 | Không bấm "Xác nhận hủy". |
| Contrast và accessibility | mục "Contrast và accessibility" ở trên | như trên | Chỉ Chrome headless, không phải audit WCAG đầy đủ. |

**Cập nhật 2026-12-17 (review Role D trên `0278afa`):** các luồng hủy 200, 202 `refund_pending` kèm tải lại, 503, double-click đúng một POST, IDOR 404 và khôi phục phiên đã được chạy lại trên giao diện hiện tại (sau #178, kèm liên kết "Tra cứu vé bảo mật") ở SHA `4549d2b`: xem [integration-rerun](../integration-rerun/README.md), gồm cả các lần lỗi và chạy lại. Các dòng "trước #178" ở bảng trên là bằng chứng lịch sử; ưu tiên bảng của integration-rerun.

**Chưa có và vì sao giữ #117 mở:** chưa kiểm tra cờ `Secure` trên HTTPS thật (Role D xác nhận trên staging); kiểu "Payment đã hoàn tiền nhưng response mất" chỉ có test PostgreSQL, chưa chạy trong trình duyệt; chưa có chấp nhận của chủ repo.

## Bảng nghiệm thu #117 theo nhóm — lịch sử 2026-12-17

Bảng này phản ánh thời điểm review Role D ngày 2026-12-17; trạng thái hiện tại theo từng AC ở [bảng đối chiếu](../integration-rerun/README.md#bảng-đối-chiếu-117--chưa-nghiệm-thu-toàn-bộ) và các lượt `bf5fd6a` bên dưới. Hành trình local `bf5fd6a` đến form đạt 12/12; QA #185 đã chạy nối tiếp OTP/QR, xem bảng AC hiện hành.

Tên test lấy từ mã nguồn trên nhánh này; kết quả test component ở `4549d2b`: account và tickets 87/87 (6 file), lint sạch. Run sau merge `8d57521`: [E2E 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125), nhưng mình không đọc lại log từng ca. Đây là đối chiếu, không phải nghiệm thu; #117 vẫn mở.

| Nhóm | Bằng chứng | Trạng thái |
| --- | --- | --- |
| Profile, tự điền checkout | `ProfilePage.test.jsx` "validates contact data and sends no privileged attributes"; `D10-E2E-02` (profile) và `D10-E2E-03` (thông tin liên hệ hiển thị khi mua) | Có test; mình chưa chạy `D10` |
| Refresh rotation, phục hồi phiên | `auth.restore.test.jsx` (5 test: khôi phục đúng một lần, đăng nhập mới thắng, hủy khi đăng xuất, xóa ID); `D10-F09` (xoay vòng cookie), `D10-E2E-02`; browser A-16 và [integration-rerun](../integration-rerun/README.md) (khôi phục phiên 3/3) | Có |
| History: dữ liệu, phân trang, bộ lọc, loading, lỗi, thử lại, rỗng | `BookingPages.test.jsx` "renders one card and one detail link per booking…", "uses API pagination…", "resets the page on filter changes…", "shows loading, generic error and retry…", "keeps HTML strings inert…" | Có (component, API giả lập); History với dữ liệu thật qua A-16 và integration-rerun |
| Detail: đúng chủ sở hữu, 400/403/404 | "treats a malformed booking code (HTTP 400) like a missing booking", "can retry a detail request after a server error"; IDOR 7/7 và 404 trên UI 2/2 trong integration-rerun; PostgreSQL `booking.history-check.mjs` | Có |
| Vé và QR hợp lệ, không lộ credential | "renders detail without ticket credentials or QR…" (khẳng định không có `qrDataUrl` hay token trong DOM); liên kết "Tra cứu vé bảo mật" tới `/tickets` cho booking đã xác nhận, ẩn cho booking pending; luồng OTP/QR ở `ticket.ui.test.jsx` và `D10-E2E-04` | Lịch sử 2026-12-17: khi đó chưa có test điều hướng; xem hành trình 12/12 `bf5fd6a` bên dưới |
| Hủy 200, 202, 503, tải lại, trạng thái server | "confirms a 200 cancellation…", "reports a 202 as pending…", "prevents duplicate submission…", "sends one cancellation request for two confirm clicks…", "does not claim success for an unexpected successful response"; integration-rerun: 503 10/10, 200 9/9, 202 và phục hồi 14/14 | Có |
| 401 | `BookingPages.test.jsx` "offers a login link that returns to %s after a 401" (cho Detail và danh sách trang 2); lỗi 401 khi hủy: "Vui lòng đăng nhập lại để hủy đặt vé." | Có (component) |
| Responsive, focus, contrast, nhãn truy cập | mục đầu README (60/60) và mục "Contrast và accessibility" ở trên | Có, trong giới hạn Chrome headless; 6 outline `auto` của Chrome chưa đo được, cần xác minh bằng mắt hoặc công cụ khác |
| Outline `auto` chưa đo được (Role D hỏi) | Cách xác minh trực quan: mở Booking History và Detail ở 360/768/1280, nhấn Tab tới select lọc và liên kết quay lại, kiểm tra có khung focus nhìn thấy. Mình chưa làm bước này ngoài script | Lịch sử 2026-12-17: khi đó chưa làm bằng mắt; xem ảnh select `bf5fd6a` bên dưới |

**Tại 2026-12-17:** chưa có regression điều hướng từ Profile và History sang tra cứu vé. Sau đó hành trình tới form đã đạt 12/12 ở `bf5fd6a` (xem [log](../integration-rerun/e2e-117-ticket-journey-log.txt)); QA #185 sau đó đã chạy OTP/QR nối tiếp; xem bảng AC hiện hành. Các tab Google Docs 04/05/06/08/11: chưa có – owner nhóm; mô tả PR và yêu cầu review lại: chưa cập nhật – owner A, tác vụ này không dùng GitHub.

## Trạng thái AC hiện hành

Xem [bảng đối chiếu #117](../integration-rerun/README.md#bảng-đối-chiếu-117--chưa-nghiệm-thu-toàn-bộ). Theo review Role D, [QA #185 E2E Foundation](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606), HEAD `1a89522`, 16/16 PASS không skip/retry, gồm E2E-03 mua → Profile/History/Detail → OTP Mailpit → QR/email → hủy, hoàn tiền và CTA ẩn sau reload. Hai commit test `101bf6c`, `3c16843` đã cherry-pick -x từ `f19278d`, `0eb0d84`. Theo bàn giao review vòng 7, Role D đọc trực tiếp [job mới](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50608287140/job/156158571689): 16 PASS, E2E-03/E2E-04 PASS, candidate `0aafd7f` + base `8d57521`. Lượt này chưa tự đọc log; CI HEAD merge `9f752eb` chưa xác minh.

Profile link 24px đã tích hợp ở [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182), merge `75518ad`: theo bàn giao, run4 đo 90×24 và 167×24 trên cây chưa commit; kiểm lại trên source hợp nhất sau merge #179. Select History đã thêm `focus-visible` tại `0aafd7f`; xem [tính contrast và test](history-select-focus-round6.txt). Tại thời điểm ghi đoạn này chưa có ảnh Tab; vòng 10 bên dưới đã chụp select ở cả ba độ rộng. Chưa claim WCAG AA đầy đủ. [D12 TLS cô lập](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949876/job/153520806831) theo D PASS Secure/HttpOnly/SameSite/Path và rotation/logout, chưa tự đọc log; TLS QA không phải cloud, public staging HTTPS chưa có – owner D. [Google Docs](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing): phần A tab 04/05/06/08/11 chưa có/chưa xác minh – owner A; sign-off toàn bộ chưa xác minh – owner A/D. Xem [bàn giao Role A](../integration-rerun/README.md#xác-nhận-bàn-giao-phạm-vi-role-a).

## Giới hạn

- Chỉ Chrome headless giả lập viewport; không phải thiết bị thật, không có Firefox hay Safari.
- HTTP localhost, không có HTTPS thật.
- Một fixture duy nhất: script mở booking `E2E-` đầu tiên trong danh sách, không kiểm tra nhiều trạng thái booking khác nhau (ví dụ đã hủy, hoàn tiền chờ xử lý).
- Lượt responsive ngày 2026-12-16 chưa đo contrast; phép đo bổ sung và giới hạn được ghi ở mục trên. Chưa thử trình đọc màn hình, chưa chạy Lighthouse; không thay thế audit accessibility đầy đủ.
- Kiểm tra mục tiêu chỉ gồm các phần tử đang hiển thị trong `main` hoặc dialog.
- `contrast-117.mjs` chỉ quét trong `main` và `[role="dialog"]` (không gồm `header`, `footer`) và chỉ lấy `button, a` cho phần focus, nên bỏ sót `select`, `input`, `[role="combobox"]`; `e2e-117-responsive.mjs` đọc `getComputedStyle` của outline ngay sau Tab nên có thể ghi màu trung gian của transition. Các giới hạn này chưa được sửa trong script.
- Lịch sử 2026-12-17: sau lượt đo cũ, hai liên kết ở Detail được thêm `focus-visible:outline-*` và khi đó chưa chạy lại trình duyệt. Lượt `bf5fd6a` bên dưới đã đo lại hai link và responsive; hành trình 12/12 được ghi ở [integration-rerun](../integration-rerun/README.md).
- Nguồn đối chiếu thêm trên CI: job B11 live-backend đo Booking History và Booking Detail ở 360, 768 và 1280px nhưng không thay thế dialog hủy và các kiểm tra riêng của script này.

## Chạy lại HEAD `bf5fd6a` (2026-12-20)

Cây ứng dụng sao chép từ commit `bf5fd6a01107cd9a33f858c3dce05c4e970b3726`, PostgreSQL 17 với 37 migration và fixture tổng hợp, Core 3040, Vite 5176, Chrome headless, HTTP local. Không chạy Payment. [Responsive txt](e2e-117-responsive-log-bf5fd6a.txt) / [JSON](e2e-117-responsive-log-bf5fd6a.json): **60/60**, 20 phép đo tại mỗi kích thước 360×740, 768×1024 và 1280×800, gồm target của link mới và không gửi POST hủy. Ảnh lưu theo hậu tố `-bf5fd6a`, ví dụ [detail 360](117-detail-360-bf5fd6a.png).

[Contrast txt](contrast-117-log-bf5fd6a.txt) / [JSON](contrast-117-log-bf5fd6a.json): tại mỗi viewport, History 25/25 node chữ đo được đạt; Detail 27/27; dialog 4/4. Focus History 2 đạt, 1 không đo được; Detail 3 đạt; dialog 3 đạt. Không có lỗi script và không có POST hủy bị chặn. Phạm vi và các hạn chế quét ở trên vẫn áp dụng; con số không chứng minh WCAG toàn bộ. Trường `date` trong JSON là giá trị cứng cũ của script, không phải ngày chạy này.

[Đo riêng computed style](focus-117-bf5fd6a.txt) / [JSON](focus-117-bf5fd6a.json), cả ba viewport: select History focus-visible, `outline: auto 1px`, không tính được tỷ lệ thực tế của nét Chrome vẽ; hai link Detail có `solid 2px`, offset 2px, cao 24px. [Ảnh select 360](focus-history-select-360-bf5fd6a.png), [link quay lại 768](focus-detail-back-768-bf5fd6a.png), [link vé 768](focus-detail-ticket-768-bf5fd6a.png); review Role B ([PR #179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179)) ghi nhận ảnh link vé có khung xanh rõ và ảnh select 360 có viền đen Chrome `auto` rõ trên nền sáng. Đây là kết quả lịch sử trước thay đổi focus select tại `0aafd7f`; xem [phép tính vòng 6](history-select-focus-round6.txt), chưa có ảnh mới. Chưa xác minh bằng mắt trên thiết bị thật.

## Vòng 6 — select History

Trên `7d7b45b` cộng thay đổi frontend chưa commit, select dùng `focus-visible:outline-2`, `outline-offset-2`, `outline-blue-700` ([source](../../../../frontend/src/features/account/BookingHistoryPage.jsx#L108)); [test](../../../../frontend/src/features/account/BookingPages.test.jsx#L77) Tab tới select và kiểm hai class. [Log](history-select-focus-round6.txt) ghi 85/85 test account, lint, công thức và giới hạn contrast. Ảnh Tab 360/768/1280 sau sửa chưa có: script cũ cần server/đăng nhập và lượt này không được chạy server. Các ảnh `bf5fd6a` ở trên không chứng minh giao diện sau sửa.

## Vòng 8 — lần thử khởi động đầu (lịch sử)

Ngày 20/12/2026, thử mã `dcd6473bed043b3d67faa3ad50dc298b3a4c7148` trong Compose `cbs-a-r8`, source gắn chỉ đọc và dùng dependency có sẵn, không cài `node_modules`. Core chạy 37 migration rồi dừng do image thiếu package `compression` mà [`public-compression.js`](../../../../backend/src/middleware/public-compression.js#L1) import; xem [lệnh, lỗi và cleanup](round8-dcd6473/run.txt), [kết quả máy đọc](round8-dcd6473/results.json). Frontend chưa sẵn sàng, không chạy browser; chưa có ảnh mới hoặc computed style, contrast, kích thước và kiểm keyboard tại ba viewport. Không suy kết quả từ các lượt lịch sử sang SHA này.

Đối chiếu source tĩnh: [select History](../../../../frontend/src/features/account/BookingHistoryPage.jsx#L106) có label và class focus-visible; [Detail](../../../../frontend/src/features/account/BookingDetailPage.jsx#L111) có điều kiện hiển thị và link vé. Các class là bằng chứng source, chưa xác minh focus thực tế hay contrast. Profile, validation/error, VND và múi giờ ở vòng này cũng **chưa xác minh**. Không có lỗi UI mới được xác nhận. Sau đó đã được phép cài dependency và chạy lại như mục bên dưới; các tab 04/05/06/08/11 và nghiệm thu chung vẫn chưa xác minh theo bảng hiện hành ở trên.


## Vòng 8b — native trên `dcd6473`

Ngày 20/12/2026, Chrome headless, PostgreSQL 17 và Mailpit container, Core/Payment/Notification và Vite native; source `dcd6473bed043b3d67faa3ad50dc298b3a4c7148`, HTTP local. Giữ nguyên [lần thất bại trước và lệnh](round8-dcd6473/run.txt). [Results](round8-dcd6473/results.json) liên kết số đo mới; không dùng kết quả này làm CI hoặc nghiệm thu toàn bộ #117.

| Phép đo sau Tab/Shift+Tab | 360, 768, 1280 |
| --- | --- |
| Profile link trong main | 89,94 × 24 px, focus-visible; [JSON](round8-dcd6473/profile-main-round8b.json), [ảnh 360](round8-dcd6473/profile-main-link-360.png) |
| Select Trạng thái History | 186 × 39 px, focus-visible; [JSON](round8-dcd6473/measurements-round8b.json), [ảnh 360](round8-dcd6473/history-select-360.png) |
| Detail: quay lại / Tra cứu vé bảo mật | 143,16 × 24 / 125,75 × 24 px, focus-visible; [JSON](round8-dcd6473/detail-round8b.json), [ảnh link vé 360](round8-dcd6473/detail-ticket-360.png) |

Các phần tử trên có outline `solid 2px`, offset 2px và computed `oklch(0.488 0.243 264.376)` tại cả ba viewport. Chuyển màu qua canvas sRGB cho RGB (20, 71, 230), tương phản **6,83:1 so với nền trắng tham chiếu**, xem JSON Profile. Đây chưa phải phép đo toàn bộ pixel liền kề từng outline; không tuyên bố toàn bộ WCAG AA. Mỗi phép đo dùng focus() rồi Tab/Shift+Tab, chưa kiểm toàn bộ thứ tự bàn phím. Script quét đầu tiên chọn link header ẩn trên 360/768 (0×0), số đó không đại diện Profile; số trong bảng là chọn lại đúng link trong main.

Ảnh Detail cho thấy ví dụ tổng hợp `224.000 ₫`, giờ `09:30 · 21/12/2026` ([ảnh](round8-dcd6473/detail-ticket-360.png)); chưa kiểm đối chiếu múi giờ đầu vào/đầu ra hay toàn bộ VND. Label History và các route được quét theo [JSON S-05](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183); validation/error các trạng thái, IDOR, reload và 200/202/503 không chạy lại trong lượt này, xem bảng AC lịch sử tại [integration-rerun](../integration-rerun/README.md). Không phát hiện lỗi sản phẩm mới từ các phép đo trên. Tabs 04/05/06/08/11 chưa xác minh – owner A; public HTTPS/cloud chưa có/chưa xác minh – owner D; sign-off chung chưa xác minh.


## Vòng 10 — native trên `532fc48`

[Log và giới hạn](round10-532fc48/run.txt) · [kết quả](round10-532fc48/results.json) · [script](round10-532fc48/audit.mjs) · [lần đầu sai selector](round10-532fc48/attempt1.json). Trên Chrome headless HTTP local, nhãn Profile và validation tên quá 100 ký tự/số điện thoại sai định dạng có `aria-invalid` và `aria-describedby`; lưu dữ liệu tổng hợp còn sau reload. [Ảnh](round10-532fc48/profile-invalid.png). Chưa kiểm trường rỗng, lỗi API 4xx/5xx hay autofill checkout.

History: giả 500 bằng Playwright route rồi retry thành công; lọc `expired` hiển thị empty state. Select sau focus() rồi Tab/Shift+Tab: 186×39 px, focus-visible, outline solid 2px tại 360/768/1280 ([360](round10-532fc48/history-select-360.png), [768](round10-532fc48/history-select-768.png), [1280](round10-532fc48/history-select-1280.png)); đây không phải kiểm mọi control hay toàn bộ WCAG. Phân trang/loading chưa chạy. Ảnh 360 hiển thị `224.000 ₫`, `09:30 · 21/12/2026`; [truy vấn](round10-532fc48/timezone.txt) cho 02:30 UTC cùng ngày.

Reload giữ phiên; localStorage không có khóa, sessionStorage có `cinema.session-user-id`, cookie `cinema_refresh` HttpOnly, SameSite Strict, Secure false trên HTTP local. Chỉ liệt kê tên/thuộc tính, chưa kiểm giá trị, rotation hay logout. Ca hủy [HTTP 200](round10-532fc48/cancel-200.json) có thông báo hoàn tiền và một subject xác nhận hủy tại thời điểm đo; 202/503, ownership 401/403/404, CTA các trạng thái và bàn phím Enter/Space/Esc chưa chạy vòng này. Không suy bằng chứng trên sang HTTPS staging. Bàn giao tabs 04/05/06/08/11 chưa xác minh – owner A; public HTTPS – owner D.

## Bổ sung đợt 4D (2026-12-20)

Kết quả mới, các phép thử chưa đạt và chưa thực hiện được ghi riêng tại [README vòng 10](round10-532fc48/README.md). Profile 409/500 mô phỏng, loading History và rotation/logout đạt trong phạm vi thử; trường rỗng không hiện lỗi bắt buộc. Những ca pagination, ownership khác chủ, CTA theo trạng thái và hủy 202/503 vẫn chưa xác minh ở đợt này.
