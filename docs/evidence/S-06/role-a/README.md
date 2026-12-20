# S-06 — Role A: tài liệu và evidence

Đối chiếu repo tại snapshot `cbe270616289dfa5d49c0ccae51ac1c688ef02f2`, đã tích hợp main `75518ad`; các audit source và log lịch sử giữ SHA riêng bên dưới. Không chạy lại lint/test hoặc server trong lần cập nhật này.

- [Kiến trúc frontend](../../../frontend-architecture.md) và [bảng đối chiếu snapshot cũ](frontend-architecture-check.md): route, provider, state, module, auth/account/booking/tickets.
- README feature: [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md).
- [Contribution](contribution-summary.md): snapshot 29 PR Role A đã merge tính đến main `75518ad`, gồm #182; thống kê commit lịch sử và mapping có chứng cứ được ghi riêng. Xác nhận của Role B được ghi riêng; phần C/D và cả nhóm chờ owner.
- [Checklist #48](final-deliverables-checklist.md): owner, artifact và giới hạn chứng cứ; không phải xác nhận hoàn thành.
- [Lint lịch sử](frontend-lint.txt), [test lịch sử](frontend-tests.txt): log tại `3ba43d4`, test chỉ auth/account/tickets, 13 file và 170 test; không chứng minh test cinema hay HEAD hiện tại.

CI D10/B11/D13 có SHA `8d57521`, khác HEAD PR; các số 16 PASS, 93/93 và 77 operations được báo cáo tại review #182 (Role D cho D10/D13, Role B cho B11). Theo báo cáo review tại #48; Role A chưa tự đọc job CI. Liên kết, phạm vi và giới hạn ghi ở checklist. Không suy ra nghiệm thu release hoặc cloud từ số liệu CI.

[QA #185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185) ghi [job E2E](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606) 16/16 tại candidate `1a89522`, gồm password reset và hành trình CTA vé/OTP/QR/hủy; xem kịch bản và giới hạn trong checklist. Đây là báo cáo QA trên candidate, không thay video hay CI trên HEAD PR này; trang log chi tiết không truy cập được trong lần rà soát.

[Google Doc báo cáo](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing): nội dung Suggesting tab 11/12 chưa được xác minh độc lập và chưa được chấp nhận theo review vòng 7; chưa xác minh 13 tab hoặc quyền giảng viên. So sánh source từ `c656775` tới `75de4ea` cho thấy thay đổi Auth/Cinema chỉ sửa class, không đổi số dòng; các README có line ref đã được rà cùng kiến trúc. Sau khi [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179) tích hợp, A cần rà lại README, line ref, sơ đồ và kịch bản theo SHA tích hợp.

## Việc còn lại không thuộc Role A

- PDF, Google Docs cuối và sơ đồ báo cáo: chưa có/chưa xác minh – owner B tổng hợp, cả nhóm đối chiếu.
- Video demo Docker/Mailpit không quá 15 phút, đủ 5 luồng: chưa có/chưa xác minh – owner D phối hợp cả nhóm.
- Cloud public/Swagger, health và xác minh deployment cuối: chưa xác minh – owner D; dữ liệu/tài khoản demo phối hợp B.
- Tab Google Docs 00–12, quyền truy cập, đóng góp và xác nhận nhóm: chưa xác minh – owner cả nhóm. Role A đã chuẩn bị nguồn đóng góp trong repo; từng thành viên cần xác nhận phần của mình.

Bản nháp [runbook năm luồng](../demo-runbook.md) và các tab [04](../google-docs-drafts/tab-04-security.md), [05](../google-docs-drafts/tab-05-frontend.md), [08](../google-docs-drafts/tab-08-testing.md), [09](../google-docs-drafts/tab-09-performance.md), [11](../google-docs-drafts/tab-11-contributions.md) là tài liệu repo, chưa xác minh đã đưa vào Google Docs.
