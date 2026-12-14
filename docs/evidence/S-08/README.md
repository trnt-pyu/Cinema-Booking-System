# S-08 · #177 · kiểm tra cục bộ

Xem [checkpoint chính](PROGRESS.md), [bản kê media](media.json) và [quy trình vận hành](operations.md). Bảng ban đầu dưới đây là mốc audit trước khi xử lý.

Base main 5a5a4f7, tiếp nhận 63fcbe9 (public/booking) và 4e52419 (Notification). Không sửa D10. Đề gốc gồm 6 ảnh trong Project Requirements.zip, mục 2–4. Đối chiếu #159/#165, #168/#173, #160/#169/#172, #121/#122/#158/#161, #32/#176, #120/#143, #42/#99, #123/#48. Kết quả các PR trước chỉ là dữ kiện lịch sử.

| Acceptance | Phạm vi cần kiểm tra | Kết quả ban đầu |
| --- | --- | --- |
| A01 · 01 | A logout, Guest cùng email, login lại, B bị từ chối, cache, trạng thái và QR | NOT VERIFIED |
| A01 · 02 | Đơn 823.000, scope, ngày, transaction, KPI, đối soát sau refund/check-in | NOT VERIFIED |
| A02 · 03 | Navigation, brand, route công khai và portal, 360/768/1280, keyboard, WCAG, screenshot, lỗi API | NOT VERIFIED |
| A03 · 04 | 24 phim, 8 combo, metadata, quyền, CSP, trailer, fallback, SSR, seed/version/refresh | NOT VERIFIED |
| A04 · 05 | Profile, auth/session, DTO, Zod, PG, API, drift, RTL | NOT VERIFIED |
| A04 · 06 | Ghế đôi, 600s, giá, combo, checkout, pending/failure/retry, idempotency | NOT VERIFIED |
| A04 · 07 | History, detail, Guest OTP, ticket, policy 120 phút và hoàn 100% | NOT VERIFIED |
| A04 · 08 | Sáu loại email, Mailpit, QR CID, plain text, escape, retry | NOT VERIFIED |
| A03 · 09 | Bootstrap, provisioning, giao dịch thật, rerun, attribution, C09 | NOT VERIFIED |
| A05 | Coverage 60%, list <200ms, seat <100ms, JS gzip ≤250KB, Lighthouse ≥80, security, CI | NOT VERIFIED |
| A06 | Một PR sau phép của owner, review A/B đúng HEAD | NOT VERIFIED |
| A07 | Merge commit bởi maintainer và bàn giao #42/#99 | NOT VERIFIED |

## UAT và giới hạn

Đọc DB cinema-demo tại thời điểm điều tra, không sửa. Chỉ có một đơn 823.000 VND tại CineNova Sài Gòn Center, customer, tạo 14/12/2026 20:23:31 ICT, suất 15/12 19:00. Lúc truy vấn booking cancelled, payment refunded. Không có đơn confirmed nào trong 08–14/12. ReportRepository lọc confirmed theo bookings.created_at, occupancy theo showtimes.starts_at trong ngày Việt Nam. Không thể kết luận trạng thái lúc chụp màn hình từ trạng thái hiện tại.

Booking repository ghi user_id NULL khi Guest và lọc theo user_id khi listMine. AuthProvider xoá cache khi logout. Chưa kết luận lỗi chỉ từ email trùng nhau.
