# S08 · #177 · checkpoint chính thức · 14/12/2026

Giữ nguyên PR đã có khi tiếp tục. Đọc git status, git log và so remote HEAD trước khi sửa. Không thay đổi main, nhánh D10, volume hoặc DB người dùng. Kiểm tra runs theo đúng SHA từ GitHub Actions. Không công bố log thô, checkpoint giao dịch hoặc ảnh vé. [Vận hành và TMDB](operations.md) · [Manifest](media.json) · [Ma trận](README.md).

## Mốc 2941284 · đường dẫn trực tiếp và hợp đồng

- 4c78023 PASS 1.315/1.315 backend, 75,37% statements, 76,41% lines khi chạy hai worker. Không thay timeout. Linux QA 185/185 sau khi sửa C05 và B10, nhưng dùng thư mục nguồn gắn trực tiếp trong lúc làm phần hiển thị suất. Chạy lại trên snapshot cố định để nghiệm thu SHA.
- Đã bổ sung screening vào phản hồi seats không rỗng. Cùng truy vấn trả về phim, poster, rạp, phòng và giờ khi mở thẳng từ URL. Trước commit đã chạy PG seat-map 1/1 và RTL booking 76/76, cập nhật manifest OpenAPI. Cần chạy lại full suite và B11 tại HEAD.
- Còn mở A01 kiểm chứng nhiều browser context, A02 ảnh ẩn dữ liệu và các route ngoài B11, A03 quyền poster hãng, playback thực tế và ảnh sản phẩm, A04 kiểm tra lại các flow sau cập nhật, A05 CI mới. A06 và A07 đang chờ. Kiểm tra Draft PR theo head trước mọi lần tạo.
- Môi trường cục bộ s08final14 có 39 đơn B12 cùng 2 đơn kiểm chứng. Dùng cổng frontend 5973, Core 3900, Payment 3901, Mailpit 8925. Các môi trường thử cinema_test riêng biệt s08pg14 (5848) và s08pg-linux14. Không dùng DB của Compose để chạy integration.

Nhánh feat/S-08-final-product-remediation. Được push đúng nhánh này và duy trì duy nhất một Draft PR vào main. Không force push, không Ready, không xin review, merge hoặc đóng issue. D10 giữ nguyên. Không đưa e2e/, backend/ci-logs/ hoặc .cache/ vào commit. Các log cục bộ chứa dữ liệu QA, không chuyển ra ngoài.

## Đã khôi phục tại ce391c625acfbf523d69c4b32f74d078d981753e

- Đã giữ 8 commit cục bộ. Code profile, lịch sử, dashboard, media, danh mục, checkout và email còn nguyên. README, vai trò, ERD, API, kiến trúc, testing, traceability và operations đã cập nhật trong workspace.
- PASS ce391c6 · frontend lint, build, 524/524, 136,60 KiB gzip. Backend 76 route, drift và lint OpenAPI, D11 26 native + 1 PG, D06 1 PG. B11 60/60 CDP, Lighthouse 99/100/100/92, p95 danh sách tối đa 12,22 ms, ghế 9,43 ms. Log cục bộ hậu tố 6.
- FAIL ce391c6 · 1/1315 bài backend vượt timeout 5 giây trong auth.config-production. Không tăng timeout, chạy riêng lại. FAIL 08dab06 · Linux 183/185 do DTO sản phẩm thêm description. B10 đã cập nhật, C05 cần bổ sung kỳ vọng null.
- PASS 08dab06 · s08final14 tạo 39 đơn theo ba tag, trong đó 27 xác nhận, 6 hủy, 6 lỗi, 9 check-in. Chạy lại tag đầu tái dùng đủ 13 đơn. Tổng 9.141.000 VND, 36 vé. Mailpit nhận cả 6 loại, QR và mã tay trên thư vé. Migration 36, down 2, up 2 trong cinema_test riêng.
- Còn kiểm tra lại Linux, coverage, report 823.000, Guest trùng email, nguồn và phong cách ảnh, giao diện, evidence đã lọc, bàn giao D10. Không lấy kết quả cũ làm chứng nhận commit mới.

## Workstream H, F và G · Compose 08dab06

- Đối soát lại trong s08final14 bằng API với Manager SG, lọc đúng cinemaId, fromDate=2026-12-08, toDate=2026-12-14. PASS mua đơn 823.000, simulator succeeded, doanh thu tăng 823.000. Lúc chạy script QA đọc nhầm user.id thay cho userId trả về khi login. Tiếp tục từ đúng một đơn trùng số tiền, trạng thái và suất chiếu, không tạo lại đơn. Sau cancel, delta so với trước mua bằng 0. Không thể suy ra trạng thái ở đúng thời điểm UAT trước đây.
- PASS PATCH hồ sơ tài khoản QA, logout 200, giao dịch Guest cùng email thất bại, login lại thấy đơn Customer và không thấy Guest, đọc trực tiếp Guest trả 404. Browser context độc lập còn cần kiểm tra.
- PASS 6 loại email Mailpit qua API, OTP đăng ký và tra cứu, reset có CTA, email trùng, vé có CID và mã nhập tay, hủy. Không lưu OTP, QR, token hay nội dung thư vào Git.

## Draft PR #178 · 08e720e326bf33b5367ae6daac37be7bff6f70ac

- [PR #178](https://github.com/trnt-pyu/Cinema-Booking-System/pull/178) đã mở từ nhánh S08 vào main. Giữ Draft và chỉ cập nhật PR này. Main lúc mở 5a5a4f7.
- PASS cả sáu workflow theo API GitHub Actions cho SHA trên. [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360797), [D13](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360634), [D11](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360442), [D12 Phase 2](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360526), [D12 Phase 3](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360571), [D08](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49324360548). Không suy ra kết quả cho HEAD mới.
- PASS cục bộ 08e720e · frontend 525 bài, 136,58 KiB gzip, backend 1.315, statements 75,37%, lines 76,41%, Linux PG 185 bài, OpenAPI lint/drift/inventory, D11 26+1, D06 1. CDP 60/60. Lighthouse desktop 99/100/100/92, CLS 0. B11 p95 (ms) movies 11,43, showtimes 9,69, cinemas 3,95, admin bookings 11,42, bookings/me 9,79, seats 8,30.

## Quản trị nhóm · sau 08e720e

Đối chiếu quyền GitHub ngày 14/12. A và B có write, D có admin. Đã rà toàn bộ 9 workflow, các template và script .github. Project automation đồng bộ trạng thái, không gán người. 34 dòng CODEOWNERS đưa phần việc A cho B/D, B cho A/D, D cho A/B, dùng chung cho cả ba. Không còn tự gán người đã rời nhóm. Giữ lịch sử #43, các phân công ban đầu và tác giả. PASS 9 bài Node cho CODEOWNERS và project automation, parse đủ YAML. CI kiểm tra danh sách tĩnh, quyền thực tế cần đối chiếu khi thành viên thay đổi.

GitHub đọc CODEOWNERS ở base của PR. Bản trong S08 chưa thể thay đổi yêu cầu review tự động của chính PR #178 cho đến khi main có quy tắc mới. Không chuyển Ready. Tiếp tục xem CI cho commit mới, kiểm tra dashboard Manager và các context trình duyệt qua B11, rồi bổ sung bằng chứng ẩn thông tin.

## Phân quyền, kiểm tra dashboard và bảo mật · sau 84db957

- 84db957 đã push vào #178. Lần đầu GitHub CI lỗi trước đo Lighthouse tại chrome-launcher, không lấy được cổng Chrome động. Chạy lại job lỗi với cấu hình giữ nguyên. Workflow khác đã đạt. GitHub API trả requested_reviewers có A và B trên Draft. Không gọi thao tác request review, không đổi trạng thái hay chỉnh review.
- PASS trên Compose QA chạy 08dab06. Dùng lại Chrome CDP B11, ba thư mục profile riêng. A mua thành công, thấy đơn trong lịch sử, đăng xuất qua nút, không còn refresh cookie. Guest dùng cùng email, simulator failed. A đăng nhập lại trong profile cũ, chỉ thấy đơn A trên DOM và API, đọc chi tiết Guest trả 404. B đăng ký và xác thực bằng OTP Mailpit, đọc đơn A trả 404. Truy vấn chỉ đếm sau các lượt thử có hai đơn Guest trùng email với user_id NULL, không có hàng liên kết nhầm và 33 đơn tài khoản không có guest_email. Dữ liệu này bao gồm các lượt thử bổ sung ngoài 39 đơn B12. Đơn thử 823.000 là cancelled/refunded.
- CodeQL #70 báo thiếu rate limit trực tiếp cho PATCH hồ sơ. Bổ sung quota theo ID sau xác thực, 10 yêu cầu/phút/tiến trình, bên cạnh quota IP sẵn có. Lần 11 trả 429, Retry-After, no-store. Đọc và tài khoản khác không dùng chung quota. Trước commit PASS 339 bài profile/RBAC, PG S05, backend lint (cảnh báo thư mục coverage sinh cục bộ), OpenAPI lint/drift. Cần xem lại CodeQL trên HEAD, không tự đóng thread.
- B11 dùng nút logout thật, kiểm tra phản hồi máy chủ và giao diện. Thêm dashboard Admin và Manager 768/1280, kiểm tra cinemaId trên cả ba API. Trước commit PASS 64/64, Lighthouse 97. Cần CI xác nhận trên SHA sau push.

## 1b87c170ac4a3357464e16a4cd9fbdb4e7b1026d · kiểm tra sau push

[CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49326827664), staging image, D11, D12 Phase 2/3 và D13 đều PASS. Lần rerun [84db957](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49325684894) cũng PASS. Cả hai mốc chưa đủ điều kiện Ready.

CodeQL #70 đã outdated, #71 vẫn chỉ ra authenticate đứng trước bộ giới hạn theo tài khoản. Đã bổ sung giới hạn 60 PATCH theo IP mỗi phút trước xác thực. Giữ mức 10 theo tài khoản sau xác thực. PASS 340 bài unit/ma trận quyền, lint và drift OpenAPI trước commit. Xem thread GitHub và run theo SHA sau push, không tự resolve. Trang chủ đang được chỉnh riêng, tránh để lẫn vào commit bảo mật.

## Trang chủ và tìm kiếm · sau ada424347f1d268e8cb2bb7607409c23ad33d13f

- 6/6 workflow đạt tại ada4243, gồm [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49327732972). npm audit --omit=dev không báo lỗ hổng trong frontend và backend.
- A02/03 · Trang chủ theo tab phim, dẫn tới lịch chiếu hoặc chi tiết. Giữ danh sách gợi ý ngoài vùng thẻ, tăng tương phản. PASS trước commit với 526 bài frontend, lint, build, 136,88 KiB gzip, B11 64/64, Lighthouse desktop 100/100/100/92, CLS 0. Ảnh trang chủ công khai trong README.
- Tiếp theo xác minh tín hiệu phát từ iframe theo từng phim, cập nhật manifest và kiểm tra lại các luồng Guest trên Compose QA. Giữ Draft #178.

## Trailer và Guest · sau bdbec31ddedee8d08fa83db33e56d1e4767faa00

- PASS 6/6 workflow [CI bdbec31](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49328444839). GitHub trả về cả hai thread CodeQL #70, #71 ở trạng thái outdated. Không tự resolve.
- A01 · Compose 08dab06, đã bổ sung Guest thanh toán thành công cùng email, OTP tra cứu, OTP mới khi hủy, DB cancelled/refunded và user_id NULL. Kiểm tra API và DOM bằng Chrome profile riêng. Chi tiết trong [ma trận](README.md).
- A03 · 24/24 decode ảnh, đúng iframe, HTTP 200, sự kiện phát, URL dự phòng và Escape khi focus ở nút trong dialog trên Compose 08dab06. Trong iframe Escape có thể bị YouTube giữ lại. Thêm nút đóng sau video và đường dẫn Mở trên YouTube. RTL kiểm tra Tab, Enter và gỡ iframe. 32/32 SHA-256 ảnh khớp [manifest](media.json).
- PASS trước commit · 526 frontend, lint/build/budget 136,88 KiB, 1.317 backend 75,41% statements và 76,45% lines, D11 26+1, D06 1, OpenAPI drift/inventory/lint, 9 bài kiểm tra phân công và automation.
- Đối chiếu HEAD với [Draft #178](https://github.com/trnt-pyu/Cinema-Booking-System/pull/178) và [Checks](https://github.com/trnt-pyu/Cinema-Booking-System/pull/178/checks) khi tiếp tục. SHA và CI của commit chứa checkpoint cập nhật trực tiếp trên PR. Chờ kết quả Linux PG và B11 sau chỉnh sửa. Các hạn chế A02/A03, review A/B, tích hợp #42 và #99 còn mở. Không tự chuyển Ready.

## Checkpoint kiểm thử ef869d48c28579b41822fc42a8f2cca6beb64c7f

- Nhánh S08 trên origin và Draft #178 trùng SHA trước khi lưu tài liệu. Main vẫn là 5a5a4f7. Không có thay đổi mã ứng dụng trong commit lưu kết quả này. Xem SHA của commit tài liệu và trạng thái mới nhất trực tiếp trên [#178](https://github.com/trnt-pyu/Cinema-Booking-System/pull/178).
- PASS 6/6 workflow tại ef869d4 · [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329417680), [D08](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329417732), [D11](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329418103), [D12 Phase 2](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329417683), [D12 Phase 3](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329417757), [D13](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49329418203). Hai thread CodeQL trước đây outdated.
- PASS Linux PostgreSQL 185/185 với source backend gắn chỉ đọc, khởi chạy trên bdbec31, source backend giữ nguyên tại ef869d4. PASS tại ef869d4 · B11 64/64, Lighthouse 100/100/100/92, CLS 0, p95 danh sách tối đa 15,33 ms và ghế 7,45 ms. Thêm 15/15 kiểm tra form và redirect. [Số đo và mẫu thô](browser-ef869d4.json). Lần đầu đo bổ sung trên Compose ghi nhận 3 trường hợp chưa thấy phần tử sau 1,05 giây, xem README.
- Tiếp tục từ git status -sb và git ls-remote origin, so với head và checks của Draft #178. Không stage e2e/ hoặc backend/ci-logs/. Kiểm tra quyền ảnh cho 5 phim, 2 ảnh tư liệu và 3 kênh trailer còn hạn chế, đối chiếu mẫu combo, hoàn thiện ảnh audit route và thiết bị thật trong A02. Xem [ma trận](README.md) trước khi xem xét review A/B, không merge, không thay đổi #99 hoặc đóng #177.

## Phase 2 · R02 (partial implementation; verification pending)

- Đối chiếu baseline `9db47a3` với Draft #178. Public list, booking và seat map đã có điều kiện phim chưa lưu trữ. Bổ sung từ chối tạo suất mới cho phim archived (404), từ chối mở bán draft archived (422), bảo vệ định danh phim của suất đã archived khi PATCH; vẫn cho phép chuyển on_sale → started → completed. Không mở rộng public listing, DTO hoặc quyền truy cập.
- Bổ sung 3 bài service và các assertion PostgreSQL/HTTP vào B10 hiện có. Chưa chạy tại môi trường chỉnh sửa (không có checkout mạng/Docker); xem kết quả CI theo SHA ứng viên, không dùng PASS của baseline cho commit mới.
- R02 còn thiếu authenticated management listing theo cinema scope, kiểm thử checkout/refund/check-in đầy đủ và race archive/maintenance. R01, R03–R08, kiểm tra media và matrix cuối còn mở; không Ready/review/merge, không thay đổi D10.

- R07: tách hero khỏi tab danh mục; chọn Dune (M03), Avatar (M05) nếu có suất on_sale chưa bắt đầu và phim vẫn now_showing, nếu không chọn phim hợp lệ có suất sớm nhất (ID tie-break). Không tạo CTA đặt vé khi lịch rỗng hoặc lỗi. Thêm kiểm thử RTL và logic lựa chọn; chưa chạy trong phiên chỉnh sửa. R07 còn kiểm tra hiệu năng, giao diện thật và media đúng quyền.

- R01: bổ sung RTL điều hướng từ reports/all sang dashboard, showtimes, prices và bookings; dashboard/reports/bookings dùng probe outlet scope, còn showtimes/prices dùng component thật với API mock. Giữ nguyên thiết kế all chỉ cho reports/bookings, hiển thị chú thích từng rạp. Chưa xác nhận browser thật.
- R03: cấu hình `CINENOVA_HIDE_FOUNDATION_FIXTURE=1` mặc định cho local Compose; `0` phục hồi discovery fixture cho QA. Lọc đúng ID + tên + địa chỉ gốc trước count/pagination/search, detail/rooms theo discovery; giữ DB, FK, thao tác nội bộ và lịch sử. Không coi đây là authorization boundary; chưa kiểm tra mọi endpoint showtime/seat hoặc staging. Thêm PostgreSQL assertion rollback không thay dữ liệu thật.
- SHA `f244c95f02488ef6a34ab0c6f900aa311cf8a144`: 6/6 workflow success theo GitHub, [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49336926280). Không dùng kết quả đó để tuyên bố PASS SHA kế tiếp.

## Phase 2 · R02 management

- Baseline ed6ccfc: 6/6 workflows success, bao gồm [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49337807456).
- Thêm GET /api/v1/admin/showtimes (JWT + Admin/Manager, live cinema assignments, no-store), phân trang gồm phim archived, không mở rộng public listing. UI có nhãn phim lưu trữ, không đưa CTA mở bán draft archived; giữ lifecycle on_sale → started → completed. PG xác minh archived, quyền Guest/Customer/Manager và rạp ngoài scope, kiểm tra route matrix, API client và B11 paths.
- OpenAPI manifest tính lại từ runtime schemas không đổi, đối chiếu chính xác SHA256 source/generated baseline trước khi tính SHA mới; CI vẫn chạy generator gốc. Chờ CI SHA mới; chưa chứng nhận toàn bộ vòng đời thanh toán/hủy/check-in.

## Phase 2 · R06/R08

- R06: trả status và movieArchived từ occupancy SQL/DTO; dashboard chỉ hiển thị suất on_sale tương lai, gồm phim archived còn vé bán để phục vụ vận hành; bỏ draft/completed/cancelled, archived không vé; kiểm tra KPI là số nguyên không âm, phân biệt lỗi và 0, sắp thứ tự ổn định. RTL kiểm tra refresh/dữ liệu lỗi, PG kiểm tra phạm vi và status. OpenAPI regenerated hashes (baseline source/generated khớp), chờ generator CI.
- R08: tất cả ảnh combo có caption Hình minh họa, giữ mô tả/giá/quantity thật; desktop 80px, mobile 66px, caption biến mất khi ảnh lỗi; regression RTL. Manifest ghi rõ composition chưa xác minh. Không tuyên bố đã tìm ảnh chính xác từng khẩu phần.

## Phase 2 · R05 maintenance guard

- ed955c5: 6/6 workflows success ([CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49339598489)). 6b23f52: 5/6; CI frontend lint reported Node undefined in a test; backend/PG/B11/OpenAPI/Compose jobs succeeded. Correct the test global to window.Node without weakening assertions.
- Add archived_at to schedule candidate metadata in seed, controlled upgrade and refresh; reject archived movies before materializing new showtimes. Add isolated PG regression for dry-run, apply, idempotency and unchanged historical rows. No production DB operation. Modern catalogue activation and concurrent-archive race remain open; await CI on this commit.

## Phase 2 · R04/R05 target catalogue preflight (NOT ACTIVE)

- `backend/db/s08-modern-selection.json`: 24 exact selected identities, 14/7/3 simulated statuses, C26-06…24 immutable namespace, reference pages from handoff. Trailer candidates are not playback approval; two additional official-channel candidates (Inside Out 2 / Pixar, Jurassic World Rebirth / Universal Pictures) found via YouTube.
- `backend/scripts/s08-modern-preflight.mjs`: read-only, rejects selection-only input, requires separate verified manifest, original five IDs, non-colliding new IDs, exact identity, metadata and rating/format evidence, distinct local image paths/hashes and official trailer/playback evidence. Checks actual file magic/hash, not a substitute for human image decode and rights verification. Optional --inventory only reads movies and lists unchanged retirements, existing-ID conflicts and edited rows; no apply flag, no writes. New unit tests exercise identity, conflict preservation and rejection of incomplete input.
- Command (only with a verified manifest): from backend, `node scripts/s08-modern-preflight.mjs --manifest=/path/to/verified.json --inventory` (explicit DATABASE_URL and existing operator guard). No credentials or raw DB rows logged. Actual verified manifest and activation for fresh/upgrade/refresh remain blocked until rights, bytes and browser playback can be verified. Current runtime stays s08.1. No fabricated metadata, no production operation.

## Phase 2 · R10 expanded B11 regression

- 01e6f1f: PG/Backend/B11/OpenAPI/Compose successful; frontend 531/532, remaining test mismatch was NBSP in Intl VND formatting vs Testing Library normalization. Normalize expected whitespace only, retain exact numeric assertion, refresh and error-state assertions.
- Extend existing B11 (not D10): verify-email, invalid reset link, /booking/demo and /ui-showcase redirects, 404 at 360/768/1280; add 360px booking detail, all Admin routes, Manager dashboard and Staff check-in; profile at all three widths. No new screenshots for auth pages; no OTP, token or private data in tracked evidence. Existing overflow/accessibility/network gates retained. Await exact candidate CI; no device/real reset/manual media PASS implied.

## Phase 2 · R02/R06 archived paid lifecycle regression

- Extend existing isolated B12 PG/Core/Payment integration (not D10): manager revenue before two paid bookings, archive their film, new sale 404, scoped management listing retains screening, customer detail remains readable, existing manual ticket check-in persists used, separate paid booking refunds through signed Core→Payment, revenue decreases by its actual amount. No real DB or email used. Await exact SHA CI; no PASS asserted yet.

## Phase 3 · Modern import transaction and catalogue-aware scheduling

- Baseline 8bdf6c4: 6/6 workflow success ([CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49342468799)). User approved coursework poster-rights exception; explicit --course-demo relaxes only rights evidence, not identity/hash/metadata/trailer checks. No rights claim.
- New transactional modern upgrade: dry-run by default, --apply --confirm required; all-or-nothing conflict block, preserve legacy titles/UUIDs, update only recognized media fields, retire unchanged B12/S08.1 rows, retain all showtimes and booking FKs. Seed/old upgrade cannot recreate obsolete catalogue after modern switch. Refresh detects modern roster from DB, refuses partial imports and uses stable IDs, current DB eligibility, room locks and movie share locks. PG integration uses synthetic metadata strictly to test mechanics; does not establish real media readiness.
- Real binary downloads unavailable in editing environment. Runtime remains S08.1 until a complete manifest and assets are supplied and controlled command applied. New CLI: npm run db:seed:modern-upgrade -- --manifest=/path/to/manifest.json --course-demo (dry-run); add --apply --confirm only after conflict-free review. Schedule refresh after import. Await CI for new SHA.

- f223003 CI found one unit mock missing the new Knex `forShare` method (1328/1329 passed). Extend the mock to assert the movie lock, retain runtime lock. D13 coverage jobs failed on same test suite; do not weaken gates.

## Phase 3 · media preparation (NOT ACTIVE)

- Local-only TMDB draft preparation: exact title/year, explicit aliases, ambiguous identity rejection, optional reviewed ID map, local 2:3 JPEG/PNG bytes and SHA-256, trailer candidates, VN source hints. No API token persisted, no DB writes or runtime dependency. Actual image dimensions now checked independently of manifest. Unit tests use synthetic header bytes and evidence, not real media acceptance.
- From backend: `npm run db:seed:prepare-media -- --output=/path/to/new-staging-directory` with `TMDB_READ_ACCESS_TOKEN` in local environment; optional `--ids=/path/to/reviewed-id-map.json`. Output must not exist; use a fresh directory for retries. Review `manifest.draft.json`, check exact metadata/ratings/format/language and full image decode, studio channel and playback. Move verified images to frontend/public/posters/s08-modern and use a separate reviewed manifest with approval `course-demo`. Then run modern upgrade dry-run and explicit confirmation as above. Source hints are references to review, not certifications. Actual TMDB import not executed here: no token/network access. No rights approval claimed; course exception remains explicit.

## 15/12/2026 · Tiếp nhận e3e2255bd2d66e284fe422778fca576ab902fb2f

Fast-forward từ 9db47a3, giữ e2e/ và backend/ci-logs/ ngoài Git. Main 5a5a4f7. GitHub CLI không có trong PATH, dùng kết nối GitHub. [CI baseline](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49345661792) và 5 workflow khác đạt tại baseline. B đã COMMENT trên e3e2255, chưa approve. Hiện chỉ A trong requested_reviewers. Không thay đổi reviewer. Đề gốc có 6 ảnh, checksum khớp bản đọc trước. Số lượng dữ liệu và các ngưỡng bổ sung theo issue và tiêu chí nhóm.

- R02 · PASS có giới hạn. GET detail công khai trả 404 cho phim lưu trữ. Lỗi cũ đọc phim trước transaction hoặc chỉ đọc snapshot khi xét giữ ghế. Kiểm tra lại phim bằng FOR SHARE trong giao dịch tạo/sửa suất, mở bán và giữ ghế. Duy trì trạng thái lịch sử và bảo vệ đổi phim. PG dùng đồ thị pg_blocking_pids để xác nhận 4 yêu cầu thật cùng chờ archive. Sau commit archive, tạo suất/giữ chỗ/sửa phim trả 404, mở bán trả 422, xem qua admin vẫn được, started/completed hợp lệ. Lần đo đầu đếm thiếu waiter gián tiếp, lần hai mong 2 kết quả dù bộ lọc mặc định on_sale. Đã sửa bài kiểm tra để đối chiếu riêng draft và on_sale, xác nhận đủ 2.
- R03 · PASS giới hạn ở bộ PG cinema, movie filter và seat map. Đồng bộ lọc đúng rạp fixture chưa sửa ở truy vấn công khai, giữ lịch sử và quyền quản trị. R07 · sửa OG/Twitter cho đúng 24 mã S08.2 và chặn đường dẫn ngoài mẫu.
- npm ci cả hai thư mục thành công. Backend 1.340/1.340, lint không lỗi, 3 cảnh báo thuộc coverage sinh cục bộ. PG showtime cạnh tranh và C05/A05/C03/movie filter đạt. FAIL riêng B12 modern dry-run trên Windows, blocked bất ngờ trong b12.seed-acceptance-check.mjs. Tiếp tục R05.
- R01/R06/R08/R10 NOT VERIFIED trên bản mới. R04 chưa có token TMDB, đang xác minh nguồn. R09 PASS quy trình Draft, chưa có phê duyệt. A01–A05 đang kiểm thử, A06 chờ A/B đúng HEAD, A07 ngoài phạm vi. Giữ Draft #178.

## R04/R05 · Sau 8bff7540e90faa12ad60176addc031a5681222dc

- 6/6 workflow PASS tại [8bff754](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49397446602). Đã xử lý bốn góp ý trong COMMENT của B qua nhóm trước và nhóm này. Không tự đánh dấu review đạt.
- Lỗi Windows đã xác định. pg trả DATE lúc nửa đêm cục bộ, so sánh qua ISO UTC làm ngày lùi một ngày ở Việt Nam. Dùng ngày lịch gốc, dùng chung hàm lập kế hoạch preflight và upgrade, đối chiếu đủ 13 trường theo bản B12 ở 5a5a4f7. Cập nhật trường nhận diện được trên cùng UUID, giữ tên lịch sử, dừng cả lô khi gặp trường tùy chỉnh. Khóa giao dịch chung cho seed/upgrade/refresh kể cả khi chưa có phòng. Bỏ phim bất hoạt trước khi xoay lịch. Chuẩn hóa tên TMDB_READ_ACCESS_TOKEN và trả lý do lỗi CLI theo danh sách an toàn, đối chiếu MIME với bytes.
- PASS trước commit 38 bài unit, 6 bài PG S08 theo giờ máy và 2 bài modern upgrade với TZ=UTC. Có hai writer đồng thời, import + seed, refresh song song, dry-run so với inventory, bảo toàn dữ liệu và trường Admin thay đổi khi timestamp không đổi. Bộ kiểm tra dùng metadata thử cho thế hệ mới, chưa chứng nhận ảnh hoặc dữ liệu phát hành thực.
- R04 BLOCKED một phần. [Uncharted từng bị cấm chiếu tại Việt Nam](https://tuoitre.vn/them-tho-san-co-vat-bi-cam-vi-duong-luoi-bo-lo-lang-hau-kiem-phim-chieu-mang-20220312152701451.htm). Không tự gán phân loại để mở bán. Chưa chứng nhận quyền poster. Tiếp tục đối chiếu nguồn và kiểm tra Compose riêng s08local15.

## R04/R08 · Đối chiếu nội dung sau e78d9a344fe3b2601718a578f73dca4f07aa3b70

[CI e78d9a3](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49398318180) và 5 workflow còn lại PASS. Đã kiểm tra 24 video YouTube khác nhau, bổ sung 14 URL vào selection. [Đối chiếu](modern-media.json) có ngày theo thị trường, thời lượng, đạo diễn, diễn viên, thể loại, mô tả tự viết, kênh và 21 gợi ý phân loại có nguồn. Từng iframe độc lập tại localhost nhận HTTP 200 và kPlay sau click (17 lần đầu, 6 lần hai, The Batman lần ba). Chưa xác nhận thời lượng phát, video chính sau quảng cáo hoặc hộp thoại trên danh mục mới. R04 và A03 BLOCKED do chưa đủ poster hợp lệ, phân loại và vấn đề C26-11. Không tự kích hoạt S08.2.

- R08 · Đã thay ảnh minh họa phần trà đào và bổ sung ảnh bắp, nước trong cùng ô theo thành phần. Giữ nguyên mô tả, giá, ID. Không xác nhận số phần, vị phô mai và mọi thành phần phụ qua ảnh. Kiểm tra hash 34 tham chiếu và liên kết chéo 24 bản ghi đạt. 9 bài backend về media và preflight đạt. Lệnh đầu truyền filter vào npm test:ci làm chạy nhầm suite tổng, đã dừng và chạy đúng hai file Vitest.
- Frontend lint, build, bundle 137,38 KB gzip PASS. Lần chạy cùng lúc Docker giải nén có hai timeout 5 giây và 5 lỗi khởi động worker. Lần riêng 533/533 PASS với 2 worker, không sửa timeout. Governance 9/9 PASS.
- R03/R10 · s08local15 mới có 7 service healthy, seed S08.1 14/7/3 và 105 suất trong DB. Tiếp theo xác minh giao dịch, Manager, Mailpit, chạy B11 và các gate còn lại. Giữ PR Draft.

## R01/R03/R06/R09/R10 · c1a60db1d686a379e55822d5e37e8a9642cc84e0

- [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49401521158) và 5 workflow khác PASS. Giữ Draft.
- Compose s08local15 trên localhost 6073, Core 4000, Payment 4001 và Mailpit 9025. Đã build lại frontend sau commit. B12 chạy ba tag 13 đơn qua API, chạy lại tag đầu dùng lại 13. Admin có 27 confirmed, 9 lượt check-in, 6 refunded, 6 failed. Doanh thu trước thử thêm 9.141.000 VND. Gặp 429 sau đợt seed, chờ hết cửa sổ rồi tạo đơn thật. Báo cáo Manager tăng đúng 823.000 VND và trả về mức cũ khi hủy. Profile lưu thành công qua API.
- PASS Manager dùng API Admin cấp hai trong bốn rạp, Chrome 1280. URL gắn rạp thứ ba không vượt quyền, selector chỉ có hai rạp và tùy chọn tất cả trong Reports/Bookings. Chuyển all → Dashboard/Showtimes/Prices đưa về 1 rạp hợp lệ, đổi rạp gửi cinemaId tương ứng. Báo cáo rạp thứ ba, rạp bị thu hồi và khi bỏ hết phân công trả 403. Đăng xuất và phục hồi phân công QA. Lần đầu đọc DOM trước khi sẵn sàng, đã đợi selector và đo lại.
- Chrome QA dùng ba hồ sơ, hai lần A thanh toán và đăng xuất hết cookie, Guest cùng email có đơn thất bại hoặc thành công, B không đọc được A (404), A không thấy Guest (404 và DOM). CDP mất kết nối khi mở lại phiên tra cứu. Nối lại trên đúng đơn cũ, xác minh OTP và OTP mới để hủy, kết quả 200. SQL xác nhận cả hai đơn Guest user_id NULL (failed, refunded). Tổng 44 đơn, 29 confirmed, 8 refunded, 7 failed, 9 vé used, 4 customer. Đã đăng ký, xác minh, quên mật khẩu, theo link, đổi mật khẩu và đăng nhập bằng Chrome. Dùng lại link trả 400. Đã kiểm tra HTML có thương hiệu và plain text 6/6 nhóm thư, vé có QR CID và mã tay.
- D13 drift FAIL trên Windows khi autocrlf đổi cả hai tệp sang CRLF dù generatedSha256 giống nhau. Xác nhận nội dung LF trùng từng byte với Git HEAD và sourceSha256. Thêm .gitattributes cho đúng hai tệp, không sửa generator hoặc manifest. PASS openapi:check-drift và lint:generated sau sửa. Tiếp tục PG, coverage, B11 và kiểm tra CI đúng SHA.

## Khôi phục FINAL SPRINT · 15/12/2026

- Xác minh local, origin và PR #178 Draft cùng 47ce6fb790cb47a3d443b9122dd34e36a9e1a5b9. [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49402535389) và 5 workflow khác đạt. B11 cục bộ trên bản này 93/93, Lighthouse 100/100/100/92. Đã xem hai ảnh checkout, đối chiếu byte với đúng thư mục đo, chỉ có form trống và dữ liệu công khai. [360](screenshots/47ce6fb-checkout-360.png) · [1280](screenshots/47ce6fb-checkout-1280.png).
- Sau sự cố, Mailpit và Notification đã dừng. Khởi động lại đúng hai container của s08local15. 7 service healthy. Giữ nguyên 29 confirmed, 8 refunded, 7 failed. Không chạy lại seed. Ba database QA S08 không có UUID C26-11 hoặc bản nhập modern. Chọn Spider-Man: No Way Home (2021) trước lần kích hoạt đầu tiên.
- Đang triển khai S08.2. Đã truy xuất TMDB, đối chiếu hai phim Mai theo đạo diễn và ngày, chọn poster tiếng Việt của Lật mặt 7. Đang kiểm thử nhập thực. Kết quả của checkpoint này chỉ dành cho S08.1.

## S08.2 · kích hoạt catalogue sau c081ec5797b9bae62eea82eb3c5c34f6925207db

- [CI c081ec5](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49449988200) và 5 workflow khác đạt. Đã nhập 24 poster TMDB thực bằng ID đối chiếu, chọn bản tiếng Việt cho M02. Chrome giải mã 24 JPEG 500 × 750, đã xem từng ảnh. Xử lý phân loại Dune T16 theo Cục Điện ảnh, Coco P, Encanto P, Spider-Man: No Way Home T13. [Manifest course-demo](../../../backend/db/s08-modern-catalog.json) dùng ngoại tuyến, ghi công trong trang nguồn. Không xác nhận giấy phép riêng của các hãng.
- PASS preflight 24, unit B12/S08/D13 128 ở lượt đầu, preflight 5 sau bổ sung kiểm thử danh mục, lint và 13/13 bài PG seed-acceptance dùng manifest thật. Bao gồm nâng cấp độc lập từ B12, S08.1, hai bootstrap đồng thời, bảo vệ sửa đổi Admin, từ chối partial/mixed và giữ dữ liệu đã thanh toán.
- s08fresh20 dùng cổng 6173/4100/4101/9125. Docker hết dải IP mặc định. Chỉ bổ sung IPAM 10.219.208.0/27 cho mạng notification-store trong overlay QA .cache/s08/network20.yml. 7 dịch vụ healthy. Fresh 14/7/3 phim, 96 on_sale đủ 14 phim, 4 draft, 4 completed.
- s08local15 preflight và dry-run trùng kế hoạch, 0 xung đột. CLI --apply --confirm thêm 19, cập nhật 5 cùng danh tính, lưu trữ 19. Chạy lại 0/0/0. Refresh 16 ngày từ 16/12 thêm 106 suất, 318 giá, 5.760 vị trí. Bỏ 8 suất cũ, 30 khung giờ chồng, chạy lại thêm 0. Không chồng lịch với đệm 15 phút ở cả hai DB. Sau khởi động lại, 140 suất đang bán cho đủ 14 phim ở bản nâng cấp. So sánh checksum mọi cột theo ID của 44 booking, 44 payment và 46 ticket đều trùng trước nâng cấp. 21 đơn liên kết phim đã lưu trữ.
- R04/R05 đã kích hoạt. Tiếp theo kiểm tra đủ dialog, UI trên dữ liệu mới, toàn bộ gates và CI đúng HEAD. Giữ Draft.

## R07/R10 · sau e14bdee7ec8449122adb400d802e84c258b765bb

- [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49450750581) và 5 workflow PASS. Chrome s08fresh20 kiểm tra 24/24 poster, iframe, liên kết dự phòng, Escape, trả focus và kPlay. Hai mẫu currentTime tăng trong video ngoài quảng cáo cho cả 24. Bản nâng cấp giữ 33 đơn của tài khoản khách QA, đơn Guest cùng email trả 404. Admin thấy 44 đơn, 29 confirmed và 9.291.000 VND. Link suất của phim lưu trữ và sơ đồ ghế trả 404, danh sách quản trị còn suất cũ. Kiểm tra lại Manager 2 rạp đạt và đã khôi phục quyền.
- Linux PG 194/194, backend 1.342/1.342, coverage services/API 75,4% statements và 76,5% lines. D11 26+1, D06 1, D09 trong bộ tổng. Lint, OpenAPI và governance đạt. Hero Dune dùng 1 lượt lịch ở bản sạch và 2 lượt ở bản nâng cấp có 140 suất, thêm 1 lượt chi tiết. Không có chuỗi truy vấn từng phim.
- R07 · Ô tìm kiếm bị cắt chữ ở 360 px, lưới một cột, nút xem trailer trên thẻ mở trang chi tiết nhưng cần nhấn thêm lần nữa. Rút gọn gợi ý, lưới 2/3/4 cột, hiện nút khi dùng bàn phím, mở đúng trailer và cuộn tới lịch sau khi dữ liệu tải xong. Đồng bộ nhãn ngày theo lịch Việt Nam. Chrome giả lập múi giờ Los Angeles, 360/768/1280 đều đúng số cột, không tràn, mở trailer một lần nhấn, Escape và focus đạt. Frontend 534/534, lint, build, bundle 137,45 KB gzip, governance 9/9. Tiếp theo chạy B11, benchmark và CI của bản giao diện.

## Final evidence closure · candidate b9070e6

Owner gửi 22 ảnh UI; xem [index](screenshots/manual-s08.2-index.md) và [acceptance](acceptance.md). Hai tài liệu Codex chỉnh dở được bảo toàn/cập nhật. Không còn blocker catalogue trong phạm vi thử; còn giới hạn A02/A03 và independent review/merge. Giữ Draft.
## Kiểm tra chốt tài liệu

Local gates 2026-12-15 11:39:31 +07:00 : services/API statements 75.4%, lines 76.5%; initial JS 137.45 KB gzip.

Read-only: cả hai project 7 service healthy, catalogue 24/4, 14/7/3, 19/4/1 format; 48 poster HTTP 200 JPEG và SHA-256 khớp manifest. Preflight 24 phim; frontend lint/unit/build/bundle, backend lint/services-API coverage, D11 native, OpenAPI check/lint/inventory/drift/generated lint, governance đều chạy thành công trước commit. CI của commit tài liệu chưa xác nhận lúc ghi. Không chạy seed, upgrade, reset volume hoặc thay dữ liệu.


## 15/12/2026 — A/B review follow-up (verification pending)
Role B approved `851d567` with three non-blocking findings; Role A requested changes (two blockers, two recommendations, README duplicate). Changes on the new branch: persisted installation marker with real PG delete/seed/refresh/upgrade regression; preserve filters on multi-cinema views while resetting booking page and stale modal; archived showtime edits fail closed consistently and public price discovery filters archived/unchanged foundation rows; real PG profile PATCH/readback/owner isolation; README and responsive comment cleanup. This is a new candidate, not covered by the previous approval or 20/20 checks. Await exact-head CI and independent re-review; no release/merge claimed.
