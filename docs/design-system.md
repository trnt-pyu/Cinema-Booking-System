# Shared UI – Foundation

Nhóm thống nhất: Tailwind CSS 4, shadcn/ui dạng JavaScript/JSX, React Router 8 Data Router, TanStack Query 5.

## Theme mẫu

- Primary: `#2563EB`; foreground `#0F172A`; background `#F8FAFC`.
- Spacing bội 4px. Border radius cơ bản 8px và 12px.
- Mobile-first; kiểm tra 360, 768, 1280px.
- Mọi trang dùng `PublicLayout` hoặc `DashboardLayout`.

`frontend/src/components/common/DemoButton.jsx` là component demo tạm, **không phải shadcn/ui**. Role A chạy `npx shadcn@latest init` trong `frontend`, chọn JavaScript (`tsx: false`) và thêm `button`, `input`, `card`, `table`, `dialog` theo nhu cầu, rồi đổi các trang demo sang shared components. Cần đảm bảo CLI không ghi đè globals.css không được review.

Đối với UI Showcase, nhấn `/ui-showcase` để xem trạng thái nút và input mẫu.
