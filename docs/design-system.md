# Shared UI – Foundation

Nhóm thống nhất: Tailwind CSS 4, shadcn/ui dạng JavaScript/JSX, React Router 8 Data Router, TanStack Query 5.

## Theme mẫu

- Primary: `#2563EB`; foreground `#0F172A`; background `#F8FAFC`.
- Spacing bội 4px. Border radius cơ bản 8px và 12px.
- Mobile-first; kiểm tra 360, 768, 1280px.
## Shared Layouts (Role B - Issue B-02)

Hệ thống cung cấp hai layout chính chuẩn responsive (360px, 768px, 1280px):

### 1. `PublicLayout` (`frontend/src/layouts/PublicLayout.jsx`)
- Dành cho khách vãng lai (Guest) và khách hàng (Customer).
- Bao gồm:
  - Top announcement banner.
  - Sticky Header với Brand Logo, thanh điều hướng desktop, tìm kiếm nhanh và nút chuyển sang Admin Portal.
  - Mobile Hamburger Menu Drawer hỗ trợ xem mượt mà trên mobile 360px.
  - Main container rộng tối đa `max-w-7xl` căn giữa (`mx-auto`).
  - Multi-column Footer chuyên nghiệp (Khám phá, Quy định, Thông tin dự án).

### 2. `DashboardLayout` (`frontend/src/layouts/DashboardLayout.jsx`)
- Dành cho Quản trị viên (Admin), Quản lý rạp (Manager) và Nhân viên soát vé (Staff).
- Bao gồm:
  - Role switcher selector giả lập vai trò (`admin`, `manager`, `staff`) hỗ trợ kiểm thử phân quyền ngay tại chỗ.
  - Phân nhóm điều hướng sidebar theo đúng 4 Role:
    - **Chung:** Dashboard tổng quan (`/admin`)
    - **Role A:** Cụm Rạp (`/admin/cinemas`), Phòng Chiếu & Sơ Đồ (`/admin/rooms`), Tài Khoản & RBAC (`/admin/users`)
    - **Role B:** Quản Lý Phim (`/admin/movies`), Lịch Chiếu Suất (`/admin/showtimes`), Bảng Giá Vé (`/admin/prices`), Báo Cáo Doanh Thu (`/admin/reports`)
    - **Role C:** Quản Lý Đơn Vé (`/admin/bookings`), Giao Dịch Thanh Toán (`/admin/payments`)
    - **Role D:** Soát Vé Check-in (`/admin/checkin`), Giám Sát Hệ Thống (`/admin/system`)
  - Mobile Drawer với overlay backdrop khi hiển thị trên màn hình nhỏ.
  - Header với Breadcrumb, Cinema Scope badge (dành cho Manager) và Role badge.

### Hướng dẫn tích hợp cho Role A, C, D:
Mọi trang nghiệp vụ mới chỉ cần gắn vào mảng `children` của `/admin` hoặc `PublicLayout` trong [router.jsx](file:///d:/Cinema-Booking-System/frontend/src/app/router.jsx), layout sẽ tự động áp dụng theme và phân quyền tương ứng.

`frontend/src/components/common/DemoButton.jsx` là component demo tạm, **không phải shadcn/ui**. Role A chạy `npx shadcn@latest init` trong `frontend`, chọn JavaScript (`tsx: false`) và thêm `button`, `input`, `card`, `table`, `dialog` theo nhu cầu, rồi đổi các trang demo sang shared components. Cần đảm bảo CLI không ghi đè globals.css không được review.

Đối với UI Showcase, nhấn `/ui-showcase` để xem trạng thái nút và input mẫu.
