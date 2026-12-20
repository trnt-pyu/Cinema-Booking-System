# Đối chiếu acceptance criteria #48 (S-06)

Đối chiếu tĩnh mã và artifact tại HEAD PR `c656775`. Trạng thái dưới đây không phải nghiệm thu hoặc sign-off nhóm. Tiêu chí và owner tổng hợp từ [issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48); việc chung cần xác nhận của cả nhóm.

| Acceptance criterion #48 | Artifact / bằng chứng đã kiểm tra | Owner | Trạng thái |
| --- | --- | --- | --- |
| Báo cáo PDF đầy đủ | [Kiến trúc frontend](../../../frontend-architecture.md), [database](../../../database.md), [OpenAPI](../../../openapi.yaml) là nguồn đầu vào. | Cả nhóm | PDF chưa có/chưa xác minh; nội dung, hình, ERD, khó khăn và bài học chờ nhóm đối chiếu. |
| Video demo ≤15 phút | [D10 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) liên quan 5 luồng | Cả nhóm; D phối hợp | Chưa có/chưa xác minh video, thời lượng, kịch bản và đủ 5 luồng trên bản triển khai cuối. CI không thay video. |
| Có repository và link triển khai | [README](../../../../README.md); issue #48 ghi URL Preview và Swagger | D/cả nhóm | Repo có tài liệu; quyền giảng viên, public SPA/Swagger và link triển khai cuối chưa xác minh – owner D/cả nhóm. |
| Docker Compose và database được nghiệm thu | [README](../../../../README.md), [database](../../../database.md), [B-12](../../B-12/README.md) | D, B phối hợp | Chưa xác minh nghiệm thu Compose/database và dữ liệu demo trên bản cuối – owner D/B. Không chạy Docker lần này. |
| Các bằng chứng kiểm thử hợp lệ | [Lint lịch sử](frontend-lint.txt), [test lịch sử](frontend-tests.txt), [B-11](../../B-11/README.md), các CI dưới đây | A/B/C/D theo phạm vi | Có evidence lịch sử; độ đầy đủ và áp dụng cho release chưa xác minh. Log Role A chỉ tại `3ba43d4`, 13 file / 170 test auth/account/tickets; không chứng minh cinema hoặc HEAD. |
| Mỗi người có PR/commit và giải thích đóng góp | [Contribution](contribution-summary.md), comment Role B ở [#48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) | Từng thành viên/cả nhóm | Role A có danh sách commit và mapping có chứng cứ; Role B tự xác nhận danh sách PR. Role C/D và xác nhận nhóm chờ owner; số commit khác số PR. |
| Không còn dữ liệu, link hoặc ảnh minh chứng bị thiếu | [B-11 screenshots](../../B-11/screenshots/), [A-12 share](../../A-12/share-page/README.md), [PR #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) | Cả nhóm; A/B/C/D theo phần | Có một phần artifact; chưa kiểm tra đầy đủ tất cả dữ liệu, hình và link nộp cuối – owner cả nhóm. |
| Cả nhóm xác nhận hoàn thành | [Contribution](contribution-summary.md); comment Role B tại #48 | Cả nhóm | Chưa có/chưa xác minh xác nhận cả nhóm; Role B chỉ ký phần của mình. |

## CI lịch sử và giới hạn

Các số dưới đây đã được Role D xác minh log tại review #48/#182; theo báo cáo review tại #48, Role A chưa tự đọc job CI. Các run có SHA main `8d57521`, không phải HEAD PR `c656775`.

- D10 [run 49825951125](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229): 16 PASS, 5 luồng, không skip/retry theo review Role D. Đây là evidence E2E, không thay video hoặc nghiệm thu cloud.
- B11 [run 49825949988](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520808258): 93/93, Lighthouse performance 100. Không suy ra toàn bộ coverage/accessibility hoặc release đạt.
- D13 [run 49825949974](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934): 77 operations OpenAPI; không suy ra toàn bộ API hay triển khai đã nghiệm thu.

## Các đầu ra và phụ thuộc còn lại

- Frontend: [kiến trúc](../../../frontend-architecture.md), [đối chiếu](frontend-architecture-check.md), README [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md) đã có; kiểm tra runtime cuối và test cinema lần này chưa thực hiện – owner A.
- 13 tab Google Docs 00–12, gồm tab 11 đóng góp và tab 12 demo/báo cáo: chưa có/chưa xác minh nội dung và quyền truy cập – owner cả nhóm.
- Cloud HTTPS, Swagger live, Core/Payment/Notification, health, database, dataset và tài khoản demo các role: chưa xác minh bản triển khai cuối – owner D; dataset/tài khoản phối hợp B. [B-12](../../B-12/README.md) là evidence nguồn, không chứng minh cloud live. CI không thay nghiệm thu cloud.
- [A-11 account](../../A-11/account/README.md), [session recovery](../../A-11/session-recovery/README.md) có evidence lịch sử; phần bổ sung [PR #179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) chưa xác minh trực tiếp. Tổng hợp phụ thuộc [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182), [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184), [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183): trạng thái review/artifact của các PR chưa xác minh trực tiếp.
- Đối chiếu toàn bộ issue, traceability, mandatory requirements, quyền repo giảng viên, ảnh và xác nhận ngoại lệ nhóm với giảng viên: chưa xác minh – owner cả nhóm. Không đánh dấu Done thay nhóm.
