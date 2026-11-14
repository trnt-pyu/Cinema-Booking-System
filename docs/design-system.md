# Shared UI & Design System (S-02)

Tài liệu quy chuẩn giao diện và Design Tokens dùng chung cho hệ thống Cinema Ticket Booking System.

Nhóm thống nhất công nghệ: **Tailwind CSS 4**, **shadcn/ui** (dạng JavaScript/JSX), **React Router 8** Data Router, **TanStack Query 5**.

---

## 1. Bảng Màu & Design Tokens Cơ Bản

- **Primary Brand Color:** `#2563EB` (Blue 600) / Active: `#1D4ED8` (Blue 700).
- **Foreground (Text chính):** `#0F172A` (Slate 900) / Text phụ: `#64748B` (Slate 500).
- **Background (Màu nền):** `#F8FAFC` (Slate 50) / Container nền: `#FFFFFF`.
- **Hệ thống Spacing:** Bội số của `4px` (`gap-1` = 4px, `p-2` = 8px, `p-4` = 16px, `p-6` = 24px).
- **Border Radius:** Chuẩn `8px` (`rounded-lg`) cho input/button và `12px` (`rounded-xl`) cho card/modal.
- **Responsive Breakpoints:** Chuẩn 3 mốc: Mobile `360px`, Tablet `768px`, Desktop `1280px`.

---

## 2. Quy Chuẩn Màu Sắc Trạng Thái Sơ Đồ Ghế (SeatMap Design Tokens)

Để bảo đảm trải nghiệm đồng nhất giữa trang đặt vé khách hàng (Role C) và giao diện quản trị phòng chiếu (Role A/B), toàn bộ hệ thống sử dụng bảng màu trạng thái ghế chuẩn sau:

| Trạng thái / Loại ghế | Mã màu Hex | Lớp CSS (Tailwind) | Mô tả hiển thị & Tương tác |
|---|---|---|---|
| **Ghế Thường (`standard`)** | `#94A3B8` | `bg-slate-300 hover:bg-slate-400 border-slate-400 text-slate-800` | Ghế đơn tiêu chuẩn, trạng thái khả dụng để đặt. |
| **Ghế VIP (`vip`)** | `#F59E0B` | `bg-amber-100 hover:bg-amber-200 border-amber-500 text-amber-900` | Ghế nằm ở khu vực trung tâm, góc nhìn đẹp nhất phòng chiếu. |
| **Ghế Đôi (`couple`)** | `#EC4899` | `bg-pink-100 hover:bg-pink-200 border-pink-500 text-pink-900` | Ghế đôi sofa ở hàng cuối, chiều rộng gấp đôi (`w-20`), bắt buộc chọn theo cặp. |
| **Ghế Đang Chọn (`selected`)**| `#2563EB` | `bg-blue-600 border-blue-700 text-white font-bold shadow-md` | Ghế khách hàng đang nhấn chọn trong phiên hiện tại. |
| **Ghế Đang Giữ Chỗ (`held`)** | `#CBD5E1` | `bg-slate-200 border-dashed border-slate-400 text-slate-400 cursor-not-allowed` | Ghế đang có người khác giữ chỗ trong 10 phút. Con trỏ cấm, hiển thị tooltip "Đang có người giữ". |
| **Ghế Đã Bán (`booked`)** | `#475569` | `bg-slate-700 border-slate-800 text-slate-400 opacity-60 cursor-not-allowed` | Ghế đã thanh toán và phát hành vé thành công. Vô hiệu hóa click. |

---

## 3. Khung Giao Diện Dùng Chung (Shared Layouts - Role B)

Hệ thống cung cấp hai layout chính chuẩn responsive (360px, 768px, 1280px):

### 3.1. `PublicLayout` (`frontend/src/layouts/PublicLayout.jsx`)
- Dành cho khách vãng lai (Guest) và khách hàng (Customer).
- Bao gồm:
  - Top announcement banner.
  - Sticky Header với Brand Logo, thanh điều hướng desktop, tìm kiếm nhanh và nút chuyển sang Admin Portal.
  - Mobile Hamburger Menu Drawer hỗ trợ xem mượt mà trên mobile 360px.
  - Main container rộng tối đa `max-w-7xl` căn giữa (`mx-auto`).
  - Multi-column Footer chuyên nghiệp (Khám phá, Quy định, Thông tin dự án).

### 3.2. `DashboardLayout` (`frontend/src/layouts/DashboardLayout.jsx`)
- Dành cho Quản trị viên (Admin), Quản lý rạp (Manager) và Nhân viên soát vé (Staff).
- Bao gồm:
  - **Role Switcher selector** giả lập vai trò (`admin`, `manager`, `staff`) hỗ trợ kiểm thử phân quyền ngay tại chỗ.
  - Phân nhóm điều hướng sidebar theo đúng 4 Role:
    - **Chung:** Dashboard tổng quan (`/admin`)
    - **Role A:** Cụm Rạp (`/admin/cinemas`), Phòng Chiếu & Sơ Đồ (`/admin/rooms`), Tài Khoản & RBAC (`/admin/users`)
    - **Role B:** Quản Lý Phim (`/admin/movies`), Lịch Chiếu Suất (`/admin/showtimes`), Bảng Giá Vé (`/admin/prices`), Báo Cáo Doanh Thu (`/admin/reports`)
    - **Role C:** Quản Lý Đơn Vé (`/admin/bookings`), Giao Dịch Thanh Toán (`/admin/payments`)
    - **Role D:** Soát Vé Check-in (`/admin/checkin`), Giám Sát Hệ Thống (`/admin/system`)
  - Mobile Drawer với overlay backdrop khi hiển thị trên màn hình nhỏ.
  - Header với Breadcrumb, Cinema Scope badge (dành cho Manager) và Role badge.

---

## 4. Hướng Dẫn Tích Hợp Cho Các Thành Viên

- Mọi trang nghiệp vụ mới của Role A, C, D chỉ cần gắn vào mảng `children` của `/admin` hoặc `PublicLayout` trong file `frontend/src/app/router.jsx`.
- Sử dụng các token màu và class Tailwind CSS đã định nghĩa, không tự ý thêm màu nền hoặc font chữ lạ ngoài design system.
- Kiểm tra trực quan giao diện mẫu tại đường dẫn `/ui-showcase`.
