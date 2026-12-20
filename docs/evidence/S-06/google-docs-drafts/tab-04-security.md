# Tab 04 — Security (bản nháp)

Nguồn [báo cáo Auth](../../../security-report-auth.md) dòng 3–25, 27–41, candidate #170 trên nền các PR nêu tại dòng 4: xác thực, refresh, RBAC và phạm vi rạp có test được liệt kê; báo cáo do tác giả chạy/đọc, không phải penetration test. Refresh cookie và Origin, giới hạn tốc độ, phân quyền và IDOR phải được đưa vào ma trận cùng điều kiện kiểm. Bộ đếm theo tiến trình và cấu hình proxy/HTTPS thật còn cần kiểm. Không đưa secret vào báo cáo.

[Testing S-05](../../../testing.md) mục 8 S-05 và [PR #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183) là đầu vào; chưa xác minh toàn bộ ma trận release. So sánh API key, HMAC và Ed25519 và chứng cứ staging HTTPS: **chờ owner D/B**. B tổng hợp, A đối chiếu Auth. Tài liệu tham khảo trong repo, không còn là gate.
