# Đối chiếu acceptance criteria #48 (S-06)

Đối chiếu artifact tại HEAD PR `75de4ea`, đã tích hợp main `75518ad`. Trạng thái dưới đây không phải nghiệm thu hoặc sign-off nhóm. Tiêu chí và owner tổng hợp từ [issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48); việc chung cần xác nhận của cả nhóm.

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

Các số dưới đây đã được Role D xác minh log tại review #48/#182; theo báo cáo review tại #48, Role A chưa tự đọc job CI. Các run có SHA main `8d57521`, không phải HEAD PR `75de4ea`.

- D10 [run 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229): 16 PASS, 5 luồng, không skip/retry theo review Role D. Đây là evidence E2E, không thay video hoặc nghiệm thu cloud.
- B11 [run 49825949988](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258): 93/93, Lighthouse performance 100. Không suy ra toàn bộ coverage/accessibility hoặc release đạt.
- D13 [run 49825949974](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934): 77 operations OpenAPI; không suy ra toàn bộ API hay triển khai đã nghiệm thu.

## QA #185 và kịch bản chuẩn bị demo

[PR #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185) báo cáo [job 50599698828](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606) 16/16 trên candidate `1a89522`; log chi tiết chưa được tự đọc lần này. Candidate này dựa trên #179, khác HEAD PR `75de4ea` và main `8d57521`. Theo review vòng 5, hai kịch bản có thể dùng để chuẩn bị demo:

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
