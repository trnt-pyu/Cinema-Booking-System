# C-09: tiến độ nghiệm thu

Issue: [#32](https://github.com/trnt-pyu/Cinema-Booking-System/issues/32).
Đây là cập nhật tiến độ, không phải nghiệm thu cuối.

## Kiểm tra ban đầu

- Candidate được chạy: `5e7b61e8b60fe6c82032c3131b33addb57758523`;
  macOS, Node.js v24.7.0. Đây không phải SHA của PR hiện tại.
- Tại `backend/`, `npm run test`: **FAIL**, 71/72 test files và
  1163/1164 tests pass. Test D-09 còn lại lỗi bind `127.0.0.2`
  (`EADDRNOTAVAIL`). Không coi kết quả này là CI pass.
- Tại `backend/`, `npm run test:coverage:services-api`: **FAIL** với cùng
  lỗi; không có báo cáo coverage để xác nhận ngưỡng.
- PostgreSQL integration và restricted profile không được chạy local trong
  lần kiểm tra này; xem evidence CI bên dưới.

## Evidence CI của candidate PR

PR #175 tại HEAD `cbfdc1823c188a84c25ae7d2cff80ea3db667d62` có
19/19 checks hoàn tất thành công. Log restricted Compose ghi checkout merge
candidate `99a16f77c7c4d63ed4bb4987f218f7782b4e206e` (HEAD trên với base
`5e7b61e8b60fe6c82032c3131b33addb57758523`). Đây là evidence của candidate
đó, không tự động áp dụng cho commit tiếp theo.

- [PostgreSQL integration](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175858/job/151400619193):
  `npm run test:integration` PASS 179/179, 0 fail, 0 skip. Các assertion
  trong log gồm C-03 availability; C-04 cạnh tranh, rollback và ghế đôi;
  C-05 Guest/Customer và price snapshot; C-06 payment/idempotency;
  C-08 ownership/scope; C-10 cancellation/refund và check-in race.
- [Restricted Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175803/job/151400618831):
  `node backend/scripts/d12-restricted-compose-qa.mjs` PASS; log ghi nhận
  C-08 history qua REST, C-10 refund, Ticket/Notification, drain/restart và
  recovery. Kết quả này không thay thế toàn bộ restricted C06/C08/C10 matrix.
- [D13 contract/coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175730/job/151400618618):
  job PASS và tạo
  [artifact coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175730/artifacts/16717914038).
  Chưa xác nhận denominator, chỉ số từng file Role C và ngưỡng final của
  báo cáo services/API; không suy ra gate coverage đã đạt từ job PASS.
- [Backend CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49214175858/job/151400618836)
  PASS trên Linux, khác với lỗi bind trong lần chạy macOS local nêu trên.

Các check CI không chứng minh năm luồng Playwright cuối hoặc hoàn thành toàn
bộ acceptance criteria. Playwright Compose và đối chiếu evidence B11 trên
candidate tích hợp cuối vẫn **NOT VERIFIED**.

## Công việc còn lại

- Đối chiếu assertions và chạy lại regression Booking/Payment/Refund trên
  candidate tích hợp cuối, bao gồm restricted C06/C08/C10 đầy đủ.
- Role B phụ trách mở rộng test, coverage, benchmark và tối ưu theo #159;
  Role C đối chiếu assertions và sử dụng evidence tương ứng với candidate;
  #165 đang mở, số liệu trên candidate khác không phải nghiệm thu cuối.
- Review tương thích dataset do B12 #168 phụ trách; phối hợp Role D dùng
  Playwright harness chung #99 cho Customer/Guest checkout, cancellation và
  failure flows. Không coi evidence lịch sử là nghiệm thu cuối.
- Đối chiếu API contract và tổng hợp evidence thật, SHA, môi trường, lệnh,
  kết quả, blocker và review trước khi hoàn tất #32.

Giữ #32 mở: các gate kỹ thuật chưa được xác nhận trên candidate cuối.
