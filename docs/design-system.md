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
| **Ghế Đôi (`couple`)** | `#EC4899` | `bg-pink-100 hover:bg-pink-200 border-pink-500 text-pink-900` | Mỗi ghế dùng ô `w-10`, giữ đúng cột số ghế; hai ghế đối ứng chọn theo cặp. |
| **Chưa có giá** | `#94A3B8` | `bg-slate-100 border-dashed border-slate-400 text-slate-500 cursor-not-allowed` | Không thể chọn khi ghế hoặc ghế đối ứng chưa có giá; giá 0 được cấu hình vẫn hợp lệ. |
| **Ghế Đang Chọn (`selected`)**| `#2563EB` | `bg-blue-600 border-blue-700 text-white font-bold shadow-md` | Ghế khách hàng đang nhấn chọn trong phiên hiện tại. |
| **Ghế Đang Giữ Chỗ (`held`)** | `#CBD5E1` | `bg-slate-200 border-dashed border-slate-400 text-slate-400 cursor-not-allowed` | Ghế đang có người khác giữ chỗ trong 10 phút. Con trỏ cấm, hiển thị tooltip "Đang có người giữ". |
| **Ghế Đã Bán (`sold`)** | `#475569` | `bg-slate-700 border-slate-800 text-slate-400 opacity-60 cursor-not-allowed` | Ghế đã thanh toán và phát hành vé thành công. Vô hiệu hóa click. |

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

## 4. Component Catalog (A-02)

Thư viện component dùng chung, xây dựng theo mẫu shadcn/ui với CVA + Tailwind CSS 4.

### 4.1. UI Primitives (`frontend/src/components/ui/`)

| Component | File | Variants / Props |
|---|---|---|
| **Button** | `button.jsx` | `variant`: default, secondary, destructive, ghost, outline, link · `size`: sm, default, lg, icon |
| **Input** | `input.jsx` | `label`, `error`, `disabled`, `type` |
| **Textarea** | `textarea.jsx` | `label`, `error`, `disabled` |
| **Select** | `select.jsx` | `label`, `error`, `disabled` |
| **Label** | `label.jsx` | Standalone form label |
| **Card** | `card.jsx` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` |
| **Badge** | `badge.jsx` | `variant`: default, secondary, destructive, outline |
| **Dialog** | `dialog.jsx` | `open`, `onClose` · Sub-components: `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter` |
| **Table** | `table.jsx` | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` |
| **Form** | `form.jsx` | `onSubmit`, `error` (validation summary) · Sub-components: `FormSection`, `FormActions` |

### 4.2. Common Components (`frontend/src/components/common/`)

| Component | File | Mô tả |
|---|---|---|
| **LoadingState** | `LoadingState.jsx` | Spinner quay + thông báo đang tải |
| **Skeleton** | `LoadingState.jsx` | Placeholder animate-pulse cho loading |
| **EmptyState** | `EmptyState.jsx` | Icon + tiêu đề + mô tả + optional action button |
| **ErrorState** | `ErrorState.jsx` | Icon cảnh báo + thông báo lỗi + nút Thử lại |

### 4.3. Utility

| Tiện ích | File | Mô tả |
|---|---|---|
| **cn()** | `frontend/src/lib/utils.js` | Merge Tailwind classes với `clsx` + `tailwind-merge` |

### 4.4. Cấu hình shadcn/ui & Dependencies

- `frontend/components.json` — cấu hình shadcn/ui cho JavaScript/JSX (`tsx: false`), alias `@/components`, `@/components/ui`, `@/lib/utils`, icon library `lucide`.
- `frontend/jsconfig.json` — alias `@/*` → `src/*` khớp với `resolve.alias` trong `vite.config.js`.
- `frontend/src/styles/globals.css` — design tokens dạng CSS custom properties tương thích shadcn/ui (`--background`, `--primary`, `--border`, `--ring`, `--radius`, …) bên cạnh token Tailwind `--color-brand`, `--color-page`.
- Dependencies đã thêm:
  - `class-variance-authority` — Quản lý variant cho component
  - `clsx` — Conditional class builder
  - `tailwind-merge` — Giải quyết xung đột class Tailwind
  - `lucide-react` — Icon library
  - `@radix-ui/react-dialog` — Dialog accessibility và focus management

> Các component theo pattern shadcn/ui. `Dialog` dùng Radix Dialog với `open`/`onClose`, liên kết tiêu đề/mô tả, giữ focus trong modal, hỗ trợ `Escape` và trả focus về phần tử trước đó khi đóng.

### 4.5. Ví dụ sử dụng

```jsx
import { Button } from '@/components/ui/button';
import { Form, FormActions } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { LoadingState } from '@/components/common/LoadingState';
import { ErrorState } from '@/components/common/ErrorState';

<Form onSubmit={handleSubmit} error={formError}>
  <Input name="email" label="Email" type="email" error={errors.email} />
  <FormActions>
    <Button type="submit">Lưu</Button>
  </FormActions>
</Form>

{isLoading && <LoadingState />}
{isError && <ErrorState onRetry={refetch} />}
```

### 4.6. Trạng thái Disabled / Loading / Error

- **Disabled:** dùng prop `disabled` của `Button`/`Input`/`Select`/`Textarea` — opacity và con trỏ được xử lý thống nhất.
- **Loading:** `LoadingState` cho vùng nội dung; `Skeleton` cho placeholder; `Button disabled` kèm icon `Loader2` khi submit.
- **Error:** `Input`/`Select`/`Textarea` nhận prop `error` (viền đỏ + `aria-invalid` + mô tả lỗi); form-level error dùng prop `error` của `Form` (role `alert`); `ErrorState` cho lỗi tải dữ liệu.

---

## 5. Hướng Dẫn Tích Hợp Cho Các Thành Viên

- Mọi trang nghiệp vụ mới của Role A, C, D chỉ cần gắn vào mảng `children` của `/admin` hoặc `PublicLayout` trong file `frontend/src/app/router.jsx`.
- Sử dụng các token màu và class Tailwind CSS đã định nghĩa, không tự ý thêm màu nền hoặc font chữ lạ ngoài design system.
- Import component từ `@/components/ui/` và `@/components/common/` — sử dụng `@` alias đã cấu hình trong Vite.
- Merge class tùy chỉnh bằng helper `cn()` từ `@/lib/utils`.
- Kiểm tra trực quan giao diện mẫu tại đường dẫn `/ui-showcase`.

### 5.1. Kiểm tra trước khi merge

```bash
cd frontend
npm run lint
npm test
npm run build
```

Kiểm tra `/ui-showcase` ở 3 breakpoint: **360px** (một cột), **768px** (hai cột), **1280px** (ba cột, bảng full-width).

---

## 6. Ảnh Minh Chứng UI Showcase

- [Mobile 360px](evidence/A-02/ui-showcase-360.png)
- [Tablet 768px](evidence/A-02/ui-showcase-768.png)
- [Desktop 1280px](evidence/A-02/ui-showcase-1280.png)
