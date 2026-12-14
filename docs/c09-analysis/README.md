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
- PostgreSQL integration, restricted C06/C08/C10 và Compose/Playwright:
  **NOT VERIFIED** trong lần kiểm tra này. Các file test hiện có không
  chứng minh kết quả chạy hay tính đầy đủ của assertions.

## Công việc còn lại

- Chạy lại regression Booking/Payment/Refund trên candidate tích hợp cuối,
  bao gồm PostgreSQL cô lập và restricted profile; kiểm tra kết quả nghiệp vụ.
- Role B phụ trách mở rộng test, coverage, benchmark và tối ưu theo #159;
  Role C đối chiếu assertions và sử dụng evidence tương ứng với candidate.
- Review tương thích dataset do B12 #168 phụ trách; phối hợp Role D dùng
  Playwright harness chung #99. Không coi evidence lịch sử là nghiệm thu cuối.
- Đối chiếu API contract và tổng hợp evidence thật, SHA, môi trường, lệnh,
  kết quả, blocker và review trước khi hoàn tất #32.

Giữ #32 mở: các gate kỹ thuật chưa được xác nhận trên candidate cuối.
