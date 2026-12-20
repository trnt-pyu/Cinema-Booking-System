# Tab 06 — Booking & Payment Flow

Guest và Customer chọn phim, suất, ghế, combo rồi thanh toán; phạm vi và ca kiểm cụ thể ở [acceptance map](../acceptance-map.md) mục Sáu AC và Từng hành vi tích hợp. [Ảnh UI](../ui-captures/README.md) ghi source `dcd6473` từ [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179), gồm Guest/Customer phim, suất, ghế, combo, payment và success, Guest failed; round10 bổ sung hủy và 4F theo [run](../ui-captures/round10/run.txt); không chứng minh HEAD #184. [PG log](../../../S-03/role-a/integration-rerun-b0d033c.txt) dòng 303, 368, 374 ghi failed không Ticket, lost callback và concurrency ở `b0d033c`. [D10 CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) được review D báo 16 PASS/5 flows `8d57521`; chưa tự đọc log. Final flow chưa xác minh – D.


Ghi chú tham khảo trong repository. Video năm luồng và runtime cuối chưa có/chưa xác minh – owner D; báo cáo/PDF – owner B; sign-off chung chưa có.
