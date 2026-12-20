# Tab 05 — Kiến trúc frontend (bản nháp)

Nguồn [frontend architecture](../../../frontend-architecture.md) dòng 7–54, 61–151 tại `cbe2706`: React Router, Public/Dashboard layout và guard; QueryClient, AuthProvider, TicketSessionProvider; các lớp server, URL, Context và local state được mô tả riêng. Sơ đồ route, component, booking và Flux nằm trong tài liệu nguồn; Flux đề xuất không được trình bày như đã triển khai. Guard client không thay kiểm tra quyền server.

CSR/SSR: phép đo local A-12 có FCP trung vị 378/144 ms (10 lần), 1848/436 ms (5 lần, throttled); LCP 802/224 ms và 2620/532 ms. Hai trang nội dung khác nhau; nguồn JSON và giới hạn tại [architecture](../../../frontend-architecture.md) dòng 151. Chưa đo release/cloud – owner A/B. [Ảnh responsive](../../S-03/role-a/responsive/README.md) có 60/60 ô FAIL theo phép đo hộp tại `478e8cb`; không suy ra 60 vi phạm WCAG. PDF chưa có/chưa xác minh – owner B. Tài liệu tham khảo trong repo, không còn là gate.
