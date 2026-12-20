# S-06 — Role A: tài liệu và evidence

Đối chiếu tĩnh source tại HEAD `11a60bde0c7a6d466af32dcc1aaeba30857b4158` và tài liệu chưa commit trong worktree. Không chạy lại lint/test hoặc server trong lần cập nhật này.

- [Kiến trúc frontend](../../../frontend-architecture.md) và [bảng đối chiếu snapshot cũ](frontend-architecture-check.md): route, provider, state, module, auth/account/booking/tickets.
- README feature: [auth](../../../../frontend/src/features/auth/README.md), [account](../../../../frontend/src/features/account/README.md), [tickets](../../../../frontend/src/features/tickets/README.md), [cinema](../../../../frontend/src/features/cinema/README.md).
- [Contribution](contribution-summary.md): 107 commit theo metadata tới `3ba43d4` (71 có khóa A-xx và 36 còn lại), cùng 5 commit sau đó tới HEAD. Chưa xác minh mapping toàn bộ PR hoặc đóng góp thành viên khác.
- [Checklist #48](final-deliverables-checklist.md): owner, artifact và giới hạn chứng cứ; không phải xác nhận hoàn thành.
- [Lint lịch sử](frontend-lint.txt), [test lịch sử](frontend-tests.txt): log tại `3ba43d4`, test chỉ auth/account/tickets, 13 file và 170 test; không chứng minh test cinema hay HEAD hiện tại.

CI D10/B11/D13 được người giao việc cung cấp có SHA `8d57521`, khác HEAD PR; liên kết, phạm vi và giới hạn ghi ở checklist. Chưa đọc trực tiếp các job trong lần rà này. Không suy ra nghiệm thu release hoặc cloud từ số liệu CI.

## Việc còn lại không thuộc Role A

- PDF báo cáo và đối chiếu nội dung cuối: chưa có/chưa xác minh – owner cả nhóm.
- Kịch bản và video demo không quá 15 phút, đủ 5 luồng: chưa có/chưa xác minh – owner cả nhóm, D phối hợp.
- Cloud public/Swagger, health và xác minh deployment cuối: chưa xác minh – owner D; dữ liệu/tài khoản demo phối hợp B.
- Tab Google Docs 00–12, quyền truy cập, đóng góp và xác nhận nhóm: chưa xác minh – owner cả nhóm. Role A đã chuẩn bị nguồn đóng góp trong repo; từng thành viên cần xác nhận phần của mình.
