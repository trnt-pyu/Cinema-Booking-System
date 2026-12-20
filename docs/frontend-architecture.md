# Kiến trúc frontend

Đối chiếu tĩnh mã tại HEAD `11a60bde0c7a6d466af32dcc1aaeba30857b4158`; số dòng dưới đây thuộc mã tại SHA này. Kết quả chạy và nghiệm thu trên môi trường triển khai cuối chưa được xác minh trong lần rà này.

## Entry, providers và ranh giới module

`frontend/src/main.jsx:9` tạo QueryClient (không retry, không refetch khi cửa sổ được focus); dòng 18–24 tạo router và render trong StrictMode. `frontend/src/app/AppProviders.jsx:5` lồng QueryClientProvider → AuthProvider → TicketSessionProvider → RouterProvider. `frontend/src/app/router.jsx:1` dùng React Router, lazy import các trang và Suspense; PublicLayout và HomePage được import trực tiếp.

| Ranh giới | Mã và trách nhiệm |
| --- | --- |
| Layout | `frontend/src/app/router.jsx:40` dùng PublicLayout; `:83` dùng DashboardLayout dưới ProtectedRoute. |
| Auth | `frontend/src/features/auth/AuthPages.jsx:51`, `:210`, `:263`, `:329` chứa các trang form và profile; `AuthProvider.jsx:31` quản lý phiên. |
| Cinema | `frontend/src/features/cinema/CinemaListPage.jsx:11` là danh sách công khai; `AdminCinemaPages.jsx:119`, `:441` quản lý rạp và phòng/ghế. API, key cache và schema nằm trong cùng feature; xem [README cinema](../frontend/src/features/cinema/README.md). |
| Movies | `frontend/src/app/router.jsx:19` nạp trang danh sách và chi tiết phim; `:60` định tuyến. |
| Booking | `frontend/src/features/booking/BookingFlowPage.jsx:378` quản lý checkout; `frontend/src/app/router.jsx:64` định tuyến sơ đồ ghế. |
| Account | `frontend/src/features/account/BookingHistoryPage.jsx:37` và `BookingDetailPage.jsx:20` dùng API booking của account. |
| Tickets | `frontend/src/features/tickets/TicketLookupPage.jsx:6`, `TicketDetailPage.jsx:10` và `TicketSession.jsx:6` xử lý tra cứu và phiên vé. |
| Admin, check-in | `frontend/src/app/router.jsx:27`–`:35` nạp các trang quản trị và check-in; cinema dùng trang trong feature cinema. |

Đây không phải ranh giới độc lập tuyệt đối: `frontend/src/features/cinema/cinema.api.js:1` dùng client của auth; `frontend/src/features/auth/AuthPages.jsx:9` import `profileSchema` và `AuthProvider.jsx:3` import `setAdminAccessToken` từ admin. Shared UI được các trang cinema import tại `frontend/src/features/cinema/AdminCinemaPages.jsx:6`–`:18`.

## Route và quyền phía client

Nguồn: `frontend/src/app/router.jsx:38`–`:100`. Guard chỉ là điều hướng phía client, không chứng minh authorization server (`frontend/src/features/auth/ProtectedRoute.jsx:4`).

| Tuyến | Trang / guard |
| --- | --- |
| `/`, `/cinemas`, `/movies`, `/movies/:id` | PublicLayout; `/cinemas` có loader dùng QueryClient (`router.jsx:44`–`:50`). |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Các trang auth (`router.jsx:52`–`:56`). |
| `/profile` | ProtectedRoute yêu cầu phiên (`router.jsx:57`). |
| `/account/bookings`, `/account/bookings/:referenceCode` | ProtectedRoute role customer (`router.jsx:58`–`:59`). |
| `/booking/showtimes/:showtimeId/seats`, `/booking/checkout` | Sơ đồ ghế và checkout (`router.jsx:63`–`:64`). |
| `/tickets`, `/tickets/detail` | Tra cứu và chi tiết (`router.jsx:65`–`:66`). |
| `/booking/demo`, `/ui-showcase` | Chỉ render trang trong test mode; ngoài test chuyển tới `/movies` và `/` (`router.jsx:62`, `:67`). |
| `/admin` | Guard admin/manager/staff, index là DashboardPage (`router.jsx:83`–`:86`). |
| `/admin/cinemas`, `/rooms`, `/users`, `/movies`, `/combos` | Admin (`router.jsx:87`–`:90`, `:93`). Các đường dẫn sau `/admin/cinemas` trong hàng này đều có tiền tố `/admin`. |
| `/admin/showtimes`, `/prices`, `/reports`, `/bookings` | Admin hoặc manager (`router.jsx:91`–`:92`, `:94`–`:95`). |
| `/admin/checkin` | Manager hoặc staff (`router.jsx:97`). |
| `/admin/payments`, `/admin/system` | Admin; lần lượt redirect tới `/admin/bookings`, `/admin` (`router.jsx:96`, `:98`). |

`AdminBookingsPage` được lazy import tại `frontend/src/app/router.jsx:34`. Tìm `AdminPlaceholder` trong `frontend/src` không có kết quả; router hiện không dùng thành phần này. Route không khớp hiển thị 404 (`router.jsx:68`).

## State và luồng dữ liệu

- **Server state:** TanStack Query lưu dữ liệu và trạng thái query. Ví dụ danh sách rạp dùng `useQuery` tại `frontend/src/features/cinema/CinemaListPage.jsx:16`; key công khai và admin riêng tại `cinema.keys.js:2`–`:11`, mutation có thể invalidation tại `:20`.
- **URL state:** tìm kiếm/trang rạp được phân tích tại `frontend/src/features/cinema/cinema-list.query.js:7`; lịch sử booking dùng search params và key theo user/page/status tại `frontend/src/features/account/BookingHistoryPage.jsx:39`–`:48`.
- **Context/session:** AuthProvider giữ session, đọc user ID từ sessionStorage và thử refresh tại `frontend/src/features/auth/AuthProvider.jsx:11`–`:22`, `:44`–`:61`; ticket context dùng state tại `frontend/src/features/tickets/TicketSession.jsx:6`.
- **Local/reducer:** `frontend/src/features/booking/BookingFlowPage.jsx:394` dùng reducer; `:38`, `:57`, `:66` lưu/khôi phục một phần dữ liệu checkout theo suất. Các form cinema dùng local state, React Hook Form và mutation (`frontend/src/features/cinema/AdminCinemaPages.jsx:1`–`:5`, `:119`–`:129`).

Luồng auth: form đăng nhập/đăng ký/xác minh hoặc trang khôi phục gọi API auth; provider xử lý phiên, refresh và logout (`frontend/src/features/auth/AuthPages.jsx:51`, `AuthProvider.jsx:31`, `auth.api.js:1`). Profile dùng schema import từ admin (`AuthPages.jsx:329`, `:345`).

Luồng account: customer vào lịch sử, query API theo page/status; chọn chi tiết theo reference code, query riêng và hỗ trợ hủy booking (`frontend/src/features/account/BookingHistoryPage.jsx:39`–`:48`, `BookingDetailPage.jsx:29`–`:53`). Trạng thái UI không thay thế kiểm tra ownership backend.

Luồng booking: sơ đồ ghế dẫn đến checkout (`frontend/src/app/router.jsx:63`–`:64`); checkout truy vấn ghế/combo, gửi create booking và xử lý payment qua mutation (`frontend/src/features/booking/BookingFlowPage.jsx:397`, `:407`, `:470`, `:557`; `checkout.api.js:26`–`:36`). Thành công thực tế của payment và backend chưa được xác minh bằng đọc mã.

Luồng tickets: trang lookup yêu cầu và xác minh mã, đưa kết quả vào ticket context rồi chuyển trang chi tiết (`frontend/src/features/tickets/TicketLookupPage.jsx:21`–`:34`). Trang chi tiết có luồng hủy guest; điều kiện UI kiểm tra mốc 120 phút (`TicketDetailPage.jsx:22`, `:39`–`:44`).

## Giới hạn đối chiếu

Đây là mô tả mã tĩnh, không phải kết quả kiểm thử mới, bằng chứng quyền backend, accessibility toàn diện hay nghiệm thu release. Bằng chứng lịch sử Role A và phạm vi kiểm tra nằm tại [S-06 Role A](evidence/S-06/role-a/README.md); đối chiếu thay đổi snapshot cũ tại [frontend-architecture-check](evidence/S-06/role-a/frontend-architecture-check.md). Hiệu năng, responsive và cloud trên SHA cuối: chưa xác minh trong lần rà này.
