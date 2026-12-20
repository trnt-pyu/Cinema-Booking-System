# Tab 06 — Booking & Payment Flow (bản nháp)

Theo [requirements](../../../requirements.md) dòng 76–108 và [booking/payment UI](../../../booking-payment-ui.md), hai luồng Customer và Guest chọn phim, suất, ghế, combo và thanh toán; Guest cung cấp thông tin liên hệ. [D10 spec](../../../../e2e/tests/integrated/booking.spec.js) và [business helper](../../../../e2e/fixtures/business.js) là nguồn kiểm thử. [D10 job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) được review D báo 16 PASS/5 flows tại main `8d57521`; log gốc chưa tự đọc, không phải SHA release. Payment thất bại, replay, lost response và đối chiếu refund cần xem từng bằng chứng [S-04 #184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184); không suy ra toàn bộ invariants từ E2E. Hành trình thực tế và video bản cuối chưa xác minh – owner D.


Tài liệu tham khảo trong repo, không còn là gate. Quyền giảng viên chưa xác minh. PDF chưa có/chưa xác minh – owner B; video và cloud/HTTPS release chưa có/chưa xác minh – owner D; xác nhận toàn nhóm chưa có.
