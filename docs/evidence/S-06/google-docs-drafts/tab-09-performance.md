# Tab 09 — Performance và usability (bản nháp)

[B-11](../../B-11/README.md) dòng 3–6 và [testing](../../../testing.md) dòng 786–795 ghi CI `7a2710b`, test-merge `11f61a1`: Lighthouse desktop performance 100, accessibility 100, best practices 100, SEO 92; đây là phép đo lịch sử theo nguồn B, không phải release hay mọi trang. Testing cũng mô tả benchmark PostgreSQL và EXPLAIN ANALYZE; đưa dataset, SHA và kế hoạch truy vấn thực tế vào báo cáo cuối, **chờ owner B**.

[A-12](../../../frontend-architecture.md) dòng 151 có phép đo CSR/SSR local, khác nội dung và không suy ra cloud. [S-03 responsive](../../S-03/role-a/responsive/README.md) dòng 3–9: 60/60 ô FAIL theo kiểm hộp, không đồng nghĩa 60 vi phạm WCAG; ảnh desktop/mobile có trong nguồn. Chưa đo lại release, chưa đánh giá accessibility toàn diện – owner A/B.
