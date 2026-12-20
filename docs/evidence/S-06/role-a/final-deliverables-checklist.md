# Đối chiếu acceptance criteria #48 (S-06)

Đối chiếu artifact tại snapshot tài liệu `cbe270616289dfa5d49c0ccae51ac1c688ef02f2`, đã tích hợp main `75518ad`. Trạng thái dưới đây không phải nghiệm thu hoặc sign-off nhóm. Tiêu chí và owner tổng hợp từ [issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48); việc chung cần xác nhận của cả nhóm.

## Sign-off bàn giao riêng Role A — 20/12/2026

Role A xác nhận đã bàn giao nguồn trong repo: [mapping PR/commit và snapshot](contribution-summary.md), README module [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md), [kiến trúc frontend](../../../frontend-architecture.md), cùng kịch bản Auth/Customer tại mục QA #185 bên dưới và [evidence S-03 Role A](../../S-03/role-a/README.md), [A-11 account](../../A-11/account/README.md). Đây là bàn giao tài liệu và nguồn kịch bản, không xác nhận chạy lại hay nghiệm thu bản cuối.

Theo review vòng 7, phần đề xuất tab 11 mục 11.13 và tab 12 đang ở dạng Suggesting, chưa được chấp nhận; nội dung Google Docs chưa được xác minh độc lập. Dùng repo làm nguồn bàn giao và đối chiếu lại số PR trước khi chấp nhận suggestion. Sign-off này chỉ dành cho A; B/C/D tự xác nhận và xác nhận cả nhóm là gate của issue #48.

| Acceptance criterion #48 | Artifact / bằng chứng đã kiểm tra | Owner | Trạng thái |
| --- | --- | --- | --- |
| Báo cáo PDF đầy đủ | [Kiến trúc frontend](../../../frontend-architecture.md), [database](../../../database.md), [OpenAPI](../../../openapi.yaml) là nguồn đầu vào. | B tổng hợp; cả nhóm đối chiếu | PDF, Google Docs cuối và sơ đồ báo cáo chưa có/chưa xác minh – owner B; nội dung, hình, ERD, khó khăn và bài học chờ nhóm đối chiếu. |
| Video demo ≤15 phút | [D10 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) liên quan 5 luồng | D; cả nhóm phối hợp | Chưa có/chưa xác minh video Docker/Mailpit, thời lượng và đủ 5 luồng trên bản triển khai cuối – owner D. CI không thay video. |
| Có repository và link triển khai | [README](../../../../README.md); issue #48 ghi URL Preview và Swagger | D/cả nhóm | Repo có tài liệu; quyền giảng viên, public SPA/Swagger và link triển khai cuối chưa xác minh – owner D/cả nhóm. |
| Docker Compose và database được nghiệm thu | [README](../../../../README.md), [database](../../../database.md), [B-12](../../B-12/README.md) | D, B phối hợp | Chưa xác minh nghiệm thu Compose/database và dữ liệu demo trên bản cuối – owner D/B. Không chạy Docker lần này. |
| Các bằng chứng kiểm thử hợp lệ | [Lint lịch sử](frontend-lint.txt), [test lịch sử](frontend-tests.txt), [B-11](../../B-11/README.md), các CI dưới đây | A/B/C/D theo phạm vi | Có evidence lịch sử; độ đầy đủ và áp dụng cho release chưa xác minh. Log Role A chỉ tại `3ba43d4`, 13 file / 170 test auth/account/tickets; không chứng minh cinema hoặc HEAD. |
| Mỗi người có PR/commit và giải thích đóng góp | [Contribution](contribution-summary.md), comment Role B ở [#48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) | Từng thành viên/cả nhóm | Role A có danh sách commit và mapping có chứng cứ; Role B tự xác nhận danh sách PR. Role C/D và xác nhận nhóm chờ owner; số commit khác số PR. |
| Không còn dữ liệu, link hoặc ảnh minh chứng bị thiếu | [B-11 screenshots](../../B-11/screenshots/), [A-12 share](../../A-12/share-page/README.md), [PR #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) | Cả nhóm; A/B/C/D theo phần | Có một phần artifact; chưa kiểm tra đầy đủ tất cả dữ liệu, hình và link nộp cuối – owner cả nhóm. |
| Cả nhóm xác nhận hoàn thành | [Contribution](contribution-summary.md); comment Role B tại #48 | Cả nhóm | Chưa có/chưa xác minh xác nhận cả nhóm; Role B chỉ ký phần của mình. |

## CI lịch sử và giới hạn

Các số dưới đây theo review #182: Role D xác minh D10/D13, Role B báo cáo B11; Role A chưa tự đọc log CI. Các run có SHA main `8d57521`, không phải snapshot tài liệu `cbe270616289dfa5d49c0ccae51ac1c688ef02f2`.

- D10 [run 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229): 16 PASS, 5 luồng, không skip/retry theo review Role D. Đây là evidence E2E, không thay video hoặc nghiệm thu cloud.
- B11 [run 49825949988](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258): 93/93, Lighthouse performance 100. Không suy ra toàn bộ coverage/accessibility hoặc release đạt.
- D13 [run 49825949974](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934): 77 operations OpenAPI; không suy ra toàn bộ API hay triển khai đã nghiệm thu.

## QA #185 và kịch bản chuẩn bị demo

[PR #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185) báo cáo [job 50599698828](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606) 16/16 trên candidate `1a89522`; log chi tiết chưa được tự đọc lần này. Candidate này dựa trên #179, khác snapshot tài liệu `cbe270616289dfa5d49c0ccae51ac1c688ef02f2` và main `8d57521`. Theo review vòng 5, hai kịch bản có thể dùng để chuẩn bị demo:

1. S-03: quên mật khẩu → nhận email → đặt lại → kiểm tra đăng nhập cũ/mới và không dùng lại link.
2. A-11: profile → lịch sử → chi tiết → CTA tra vé → OTP/QR/email → hủy, kiểm tra CTA sau reload; theo dõi trạng thái refund theo phản hồi thực tế.

Đây là evidence/kịch bản từ candidate QA, không phải video và không chứng minh bản triển khai cuối. D phối hợp cả nhóm quay video ≤15 phút đủ cả 5 luồng theo #48, gồm simulator, email vé QR, tra cứu và hủy/refund; chưa có/chưa xác minh. #182 đã merge `75518ad`; sau khi #179 tích hợp, A/D cập nhật kịch bản và chạy/xác minh lại trên SHA cuối.

## Bảng bàn giao và tab 00–12

Link [Google Doc](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing) do nhóm cung cấp; chưa truy cập được để kiểm nội dung hay quyền giảng viên. Các tệp repo bên dưới chỉ là nguồn đầu vào, không chứng minh tab đã hoàn thành. Tên tab không ghi khi chưa xác minh.

| Mục | Owner | Artifact/link hiện có | Trạng thái / việc cần làm |
| --- | --- | --- | --- |
| PDF cuối | B tổng hợp; cả nhóm đối chiếu | [Kiến trúc frontend](../../../frontend-architecture.md), [database](../../../database.md), [OpenAPI](../../../openapi.yaml) | Chưa có/chưa xác minh PDF và sơ đồ báo cáo – owner B; đối chiếu nội dung đề, ERD, ảnh, security, coverage, performance và bài học. |
| Video | D; cả nhóm phối hợp | [QA #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185) | Chưa có/chưa xác minh video Docker/Mailpit, thời lượng và đủ 5 luồng trên bản cuối – owner D; CI không thay video. |
| Cloud/Swagger, 3 services, health | D; B phối hợp dataset/tài khoản | [README repo](../../../../README.md), [B-12](../../B-12/README.md) | Chưa xác minh SPA/Swagger public, services, PG, dataset, tài khoản, Docker clean/rerun và health trên bản cuối; D/B xác minh, không đưa credentials vào Git. D08 preview không phải full public deployment. |
| Tab 00 | Cả nhóm | [S-03](../../S-03/README.md) | Chưa xác minh tiến độ/phân công và blockers trong Doc. |
| Tab 01 | Cả nhóm | [README repo](../../../../README.md) | Chưa xác minh nội dung tab. |
| Tab 02 | Cả nhóm | [README repo](../../../../README.md) | Chưa xác minh nội dung tab. |
| Tab 03 | Cả nhóm | [Database](../../../database.md) | Chưa xác minh nội dung tab. |
| Tab 04 | A/D | [Testing](../../../testing.md) | Chưa xác minh nội dung Auth/security trong tab. |
| Tab 05 | A | [Kiến trúc frontend](../../../frontend-architecture.md) | Chưa xác minh nội dung trong tab. |
| Tab 06 | C/D | [OpenAPI](../../../openapi.yaml) | Chưa xác minh nội dung booking/payment trong tab. |
| Tab 07 | C/D | [OpenAPI](../../../openapi.yaml) | Chưa xác minh nội dung ticket/check-in trong tab. |
| Tab 08 | A/B/C/D | [Testing](../../../testing.md), [B-11](../../B-11/README.md) | Chưa xác minh kết quả test/coverage và SHA release trong tab. |
| Tab 09 | A/B | [B-11](../../B-11/README.md), [ảnh B-11](../../B-11/screenshots/) | Chưa xác minh performance, usability và ảnh trong tab. |
| Tab 10 | Cả nhóm; D phối hợp | [README repo](../../../../README.md) | Chưa xác minh nội dung tab và deployment cuối. |
| Tab 11 | Từng thành viên/cả nhóm; B tổng hợp | [Mapping Role A và xác nhận Role B](contribution-summary.md) | Role A có mapping; B tự xác nhận phần mình; C/D chờ từng owner. Suggestion mục 11.13 chưa được xác minh độc lập và chưa được chấp nhận theo review vòng 7; số liệu cần cập nhật theo repo: 29 PR tính đến main `75518ad`, gồm #182. Commit count không phải PR count. |
| Tab 12 | Cả nhóm; D phối hợp | [QA #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185), [contribution](contribution-summary.md) | Chưa xác minh kịch bản 5 luồng, phân công, link video và mapping PR/đóng góp từng người trong tab; C/D chờ owner. **Cập nhật 20/12/2026:** phần Role A trong tab 12 (hạng mục còn lại và kịch bản Customer/vé) đã được gửi dưới dạng gợi ý chỉnh sửa, chờ chấp nhận; kịch bản 5 luồng và video vẫn thuộc cả nhóm. |
| Sign-off, quyền repo/giảng viên và Project | Cả nhóm | [Contribution](contribution-summary.md), [issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) | Chưa có/chưa xác minh xác nhận cả nhóm, quyền giảng viên và trạng thái GitHub Project; mỗi owner tự xác nhận. |

## Tổng hợp release và TODO có điều kiện

- Owner A/B/C/D đối chiếu S-03 [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182), S-04 [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184), S-05 [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183), S-06 [#181](https://github.com/trnt-pyu/Cinema-Booking-System/pull/181), S-07 [traceability Role A](../../../traceability-role-a.md) với SHA release thực tế; chưa xác minh tổng hợp cuối. Không biến việc này thành phụ thuộc chặn công việc độc lập của các owner.
- #182 đã merge `75518ad`; [S-03 Role A](../../S-03/role-a/README.md) có evidence theo SHA riêng. Đã rà thay đổi frontend và line ref sau #182 tại `75de4ea`; chưa chạy test. Sau khi #179 tích hợp, owner A rà lại README/module, line ref, sơ đồ và kịch bản theo SHA mới; A/D xác minh runtime cuối. Các nguồn ở PR khác không được coi là file có sẵn trên nhánh này.
- Cả nhóm lập và kiểm danh sách link/ảnh thiếu, mandatory requirements và quyền truy cập khi có bản nộp cuối; chưa có danh sách đầy đủ. Issue #48 chỉ nghiệm thu/đóng sau khi đủ bằng chứng và xác nhận; việc merge PR tài liệu trước, nếu được quyết định, không đồng nghĩa đóng issue.

## Các đầu ra và phụ thuộc còn lại

- Frontend: [kiến trúc](../../../frontend-architecture.md), [đối chiếu](frontend-architecture-check.md), README [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md) đã có; kiểm tra runtime cuối và test cinema lần này chưa thực hiện – owner A.
- 13 tab Google Docs 00–12, gồm tab 11 đóng góp và tab 12 demo/báo cáo: chưa có/chưa xác minh nội dung và quyền truy cập – owner cả nhóm.
- Cloud HTTPS, Swagger live, Core/Payment/Notification, health, database, dataset và tài khoản demo các role: chưa xác minh bản triển khai cuối – owner D; dataset/tài khoản phối hợp B. [B-12](../../B-12/README.md) là evidence nguồn, không chứng minh cloud live. CI không thay nghiệm thu cloud.
- [A-11 account](../../A-11/account/README.md), [session recovery](../../A-11/session-recovery/README.md) có evidence lịch sử; [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) chưa merge, implementation `0aafd7f` được Role D approve theo thông tin review cung cấp, chưa xác minh độc lập. [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) đã merge `75518ad` và có [artifact S-03](../../S-03/role-a/README.md); review/artifact [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184), [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) chưa xác minh trực tiếp.
- Đối chiếu toàn bộ issue, traceability, mandatory requirements, quyền repo giảng viên, ảnh và xác nhận ngoại lệ nhóm với giảng viên: chưa xác minh – owner cả nhóm. Không đánh dấu Done thay nhóm.

## Ma trận task và Final Submission Compliance bổ sung

Mốc kiểm file: commit `cbe270616289dfa5d49c0ccae51ac1c688ef02f2`, 20/12/2026; các bản nháp S-06 mới là thay đổi tài liệu sau mốc đó, chưa có SHA commit. Mỗi hàng có nguồn, kết quả và hành động; **chưa xác minh** không phải đạt. [Issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) là danh sách yêu cầu.

| Task / nội dung bắt buộc | Nguồn và mốc | Kết quả; owner và hành động |
| --- | --- | --- |
| Repository, quyền giảng viên, không commit secret | [README](../../../../README.md) dòng 1–35, 81; snapshot `cbe2706` | Repo và hướng dẫn có; quyền giảng viên, kiểm toàn bộ lịch sử secret chưa xác minh – cả nhóm kiểm quyền và rà an toàn. |
| README root, ENV, Compose | [README](../../../../README.md) dòng 7–35, 38–81; `cbe2706` | Có hướng dẫn; thực thi và tính đúng trên release chưa xác minh – D xác minh. |
| README service/module | README [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md); `cbe2706` | Bốn feature có README; `frontend/README.md` và `backend/README.md` chưa có, kiểm đủ service/module chưa hoàn tất – A/B/D lập danh sách và bổ sung theo owner. |
| Lịch sử PR/commit và giải thích cá nhân | [contribution](contribution-summary.md), snapshot main `75518ad` 20/12/2026 | Danh sách A 29 mục PR có phạm vi, B đã xác nhận phần mình theo nguồn; C/D và nhóm chưa xác minh – từng owner cung cấp, không gán thay. |
| Demo account mọi role, dữ liệu, PostgreSQL | [B-12](../../B-12/README.md), [README](../../../../README.md) dòng 165, dataset `2026.12-s08.2` | Có tài liệu dataset; account Admin/Manager/Staff/Customer, on_sale và DB release chưa xác minh – B/D chuẩn bị, chuyển thông tin qua kênh an toàn. |
| SPA public, Swagger, 3 services, health/readiness | [README](../../../../README.md) dòng 25–31, 107–110; [deployment](../../../deployment.md) dòng 5–19, 155; `cbe2706` | Có URL Preview lịch sử và lệnh local; live, HTTPS, isolation, full cloud 3 service chưa xác minh – D/B kiểm SHA/URL; ngoại lệ local cần giảng viên xác nhận. |
| Docker Compose, DB sạch/rerun | [deployment](../../../deployment.md) dòng 5–9; `cbe2706` | Có lệnh và hướng dẫn volume; chưa chạy lần này, nghiệm thu release chưa có – D chạy và ghi SHA/evidence. |
| Giới thiệu, use cases, user stories | [requirements](../../../requirements.md) dòng 8–108; `cbe2706` | Có yêu cầu và năm luồng; đầy đủ trong PDF/từng tab chưa xác minh – B tổng hợp, nhóm đối chiếu. |
| SOA, service boundaries, ERD, bảng, constraints/index | [database](../../../database.md), [deployment](../../../deployment.md), [OpenAPI](../../../openapi.yaml); `cbe2706` | Có nguồn; sơ đồ/báo cáo và đối chiếu schema release chưa xác minh – B/D kiểm. |
| API conventions, OpenAPI excerpts | [OpenAPI](../../../openapi.yaml), [testing](../../../testing.md) dòng 321, 331; CI `8d57521` | D13 77 operations theo review; log yêu cầu đăng nhập, chưa tự đọc; chưa kiểm từng endpoint hay report – B/D. |
| Frontend routes, component, Flux, state, CSR/SSR | [architecture](../../../frontend-architecture.md) dòng 7–54, 61–151; `cbe2706` | Có nguồn và số đo lịch sử, đề xuất Flux phân biệt với code; tab/PDF và release chưa xác minh – A/B. |
| Mô tả chức năng và ảnh desktop/mobile, responsive/accessibility | [S-03 responsive](../../S-03/role-a/responsive/README.md) dòng 3–9, 11–34; source `478e8cb`; [B-11](../../B-11/README.md) dòng 3–6 | Có ảnh, S-03 60/60 ô FAIL theo phép đo hộp; không suy ra 60 lỗi WCAG. Bộ ảnh cuối và sửa lỗi chưa xác minh – A/B. |
| Security matrix §3.1, API key/HMAC/Ed25519 | [security report](../../../security-report-auth.md) dòng 3–25, 27–41; [testing](../../../testing.md) mục D13; `cbe2706` | Có báo cáo Auth và test lịch sử; so sánh ba cơ chế và security matrix toàn hệ thống trong PDF chưa xác minh – B/D. |
| Test §3.2, coverage services/api | [S-03](../../S-03/role-a/README.md) dòng 12–28 `3ba43d4`; [B-11](../../B-11/README.md) dòng 11–24 `7a2710b`/merge `11f61a1` | Có log và bảng lịch sử; coverage release và tính đầy đủ chưa xác minh – B. |
| Performance, EXPLAIN ANALYZE, Lighthouse | [B-11](../../B-11/README.md), [testing](../../../testing.md) dòng 786–795; `7a2710b`/`11f61a1` | Có số liệu lịch sử và phương pháp; phép đo release, kế hoạch truy vấn và giải thích cuối chờ B. |
| Docker, CI/CD, cloud trong PDF | [deployment](../../../deployment.md); [testing](../../../testing.md) dòng 321; `cbe2706` | Có tài liệu và CI lịch sử; bản cuối và link artifact chưa xác minh – B/D. |
| Khó khăn, giải pháp, bài học | [security report](../../../security-report-auth.md) dòng 27–41; `cbe2706` | Có các hạn chế kỹ thuật làm đầu vào, bài học cả nhóm và nội dung PDF chưa có/chưa xác minh – B và từng owner. |
| Google Docs 00–12, tab 11/12 | [Doc nhóm](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing), [nháp repo](../google-docs-drafts/tab-04-security.md), [runbook](../demo-runbook.md); `cbe2706` + nháp chưa commit | Chưa đọc được Doc/quyền, chưa xác nhận 13 tab hay suggestion – B tổng hợp, cả nhóm đối chiếu. |
| PDF, video ≤15 phút trên release | [runbook](../demo-runbook.md); `cbe2706` + nháp chưa commit | Chưa có/chưa xác minh PDF – B; video, độ dài và thực thi 5 luồng – D. Không dùng CI thay video. |
| Payment simulator, email QR/tra cứu, hủy/refund | [requirements](../../../requirements.md) dòng 90–106; [runbook](../demo-runbook.md); `cbe2706` + nháp | Kịch bản có điểm kiểm; kết quả thực tế và trạng thái refund release chưa xác minh – D/nhóm. |
| Project, issue, S-07, mandatory requirements, thiếu ảnh/link, sign-off | [traceability A](../../../traceability-role-a.md), [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) `75518ad`, [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184), [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) | Chưa xác minh Project, toàn bộ issue và traceability hệ thống/S-07, quyền và sign-off nhóm – A tổng hợp, từng owner xác nhận. #48 giữ OPEN theo review; ngoại lệ cần giảng viên xác nhận. |

Nguồn đối chiếu thêm [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) (chưa xác minh tích hợp): A rà lại kiến trúc/README và D xác minh kịch bản sau tích hợp, với SHA release thực tế. Không có thư mục S-04/S-05 trên nhánh tại mốc trên; không coi liên kết PR là artifact local. Các job CI trang công khai yêu cầu đăng nhập để xem log: các con số nêu tại mục CI là báo cáo review đã đọc, chưa xác minh log độc lập.

### Đối chiếu bổ sung S-03–S-05 và A-11

| Phạm vi | Nguồn / mốc | Kết quả và hành động |
| --- | --- | --- |
| S-03 #45: Auth, Admin, Guest, FK, OpenAPI, integration | [S-03](../../S-03/role-a/README.md) dòng 12–47; local `3ba43d4`, CI `8d57521` theo review; [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) merge `75518ad` | Có evidence từng phần và ảnh; tổng nghiệm thu, bug/Project và tab 00/08 chưa xác minh – A/B/D. |
| S-04 #46: Guest/Customer, hold, payment success/fail, QR/email, lookup, cancellation/refund, idempotency, race/recovery | [D10 tests](../../../../e2e/tests/integrated/booking.spec.js) dòng 17–46, [operations](../../../../e2e/tests/integrated/operations.spec.js) dòng 21–47; [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184); source `cbe2706` | Có mã kiểm một phần; coverage của từng AC và evidence tích hợp release, ảnh/video, lost-response, double booking/payment/ticket và race chưa xác minh – B/D, chờ owner nghiệp vụ xác nhận. |
| S-05 #47: 5 roles, unit/API/RTL/E2E, security matrix, coverage, perf, a11y | [B-11](../../B-11/README.md) dòng 11–24, [testing](../../../testing.md) dòng 786–795; CI `7a2710b`/merge `11f61a1`; [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) | Có báo cáo lịch sử; từng mandatory target, bugs và release chưa xác minh – B/D/A. |
| A-11 #117: profile, history/detail, ownership, session, hủy/refund, responsive | [A-11 account](../../A-11/account/README.md), [testing](../../../testing.md) dòng 608–618, 638–649; `52cf695` và các mốc riêng trong nguồn; [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) | Có evidence lịch sử; API thật, trạng thái hủy/refund, ownership và responsive trên source tích hợp cuối chưa xác minh – A/D và owner nghiệp vụ. |

Các nháp để B đối chiếu trước khi dán: [04 security](../google-docs-drafts/tab-04-security.md), [05 frontend](../google-docs-drafts/tab-05-frontend.md), [08 testing](../google-docs-drafts/tab-08-testing.md), [09 performance](../google-docs-drafts/tab-09-performance.md), [11 contributions](../google-docs-drafts/tab-11-contributions.md). Đây không phải bằng chứng nội dung đã có trong Google Docs.


## Trạng thái nguồn 13 tab — cập nhật 4C

Phân loại dưới đây là trạng thái bàn giao nguồn, không phải nghiệm thu Google Docs. Suggesting chỉ theo review vòng 7, chưa xác minh độc lập và chưa được chấp nhận.

| Tab | Nguồn / trạng thái |
| --- | --- |
| 00 | [Bản nháp trong repo](../google-docs-drafts/tab-00-progress.md) |
| 01 | Chưa có bản nháp trong repo – owner B/cả nhóm |
| 02 | Chưa có bản nháp trong repo – owner B/cả nhóm |
| 03 | Chưa có bản nháp trong repo – owner B/cả nhóm |
| 04 | [Bản nháp trong repo](../google-docs-drafts/tab-04-security.md) |
| 05 | [Bản nháp trong repo](../google-docs-drafts/tab-05-frontend.md) |
| 06 | [Bản nháp trong repo](../google-docs-drafts/tab-06-booking-payment.md) |
| 07 | [Bản nháp trong repo](../google-docs-drafts/tab-07-ticketing-checkin.md) |
| 08 | [Bản nháp trong repo](../google-docs-drafts/tab-08-testing.md) |
| 09 | [Bản nháp trong repo](../google-docs-drafts/tab-09-performance.md) |
| 10 | [Bản nháp trong repo](../google-docs-drafts/tab-10-deployment.md) |
| 11 | Đã gửi Suggesting theo review; [bản nháp trong repo](../google-docs-drafts/tab-11-contributions.md) |
| 12 | Đã gửi Suggesting phần A theo review; [bản nháp trong repo](../google-docs-drafts/tab-12-demo-final-report.md) |

## Kiểm chứng release cần bàn giao

| Hạng mục | Nguồn / SHA | Kết quả và action |
| --- | --- | --- |
| Compose, PostgreSQL, seed/demo account | [README](../../../../README.md) dòng 7–35, 163–195; [B-12](../../B-12/README.md) | Hướng dẫn có; clean/rerun, dataset và account release chưa xác minh – D/B. |
| Core/Payment/Notification và health | [README](../../../../README.md) dòng 25–33 | Endpoint và readiness nội bộ được tài liệu hóa; runtime release chưa xác minh – D. |
| Preview / Swagger | [deployment](../../../deployment.md) dòng 19, 155; [Preview](https://cinema-booking-staging.onrender.com/), [Swagger](https://cinema-booking-staging.onrender.com/docs/) | URL lịch sử, Preview bị giới hạn; live/HTTPS/full cloud và SHA release chưa xác minh – D. |
| Năm flow | [D10 job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229), `8d57521` | Theo review D 16 PASS/5 flows, log chưa tự đọc; không xác nhận bản release. |
| Video ≤15 phút | [Runbook](../demo-runbook.md) | Kịch bản 14:30 dự kiến; video, thời lượng và link thật chưa có – D. |
