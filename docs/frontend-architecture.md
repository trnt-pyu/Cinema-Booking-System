# Kiến trúc frontend

Đối chiếu tĩnh mã tại HEAD `c656775c930d9ce771dc939c6497d7d8ef48e825`; số dòng dưới đây thuộc mã tại SHA này. Kết quả chạy và nghiệm thu trên môi trường triển khai cuối chưa được xác minh trong lần rà này.

## Entry, providers và ranh giới module

`frontend/src/main.jsx:9` tạo QueryClient (không retry, không refetch khi cửa sổ được focus); dòng 18–24 tạo router và render trong StrictMode. `frontend/src/app/AppProviders.jsx:5` lồng QueryClientProvider → AuthProvider → TicketSessionProvider → RouterProvider. `frontend/src/app/router.jsx:1` dùng React Router, lazy import các trang và Suspense; PublicLayout và HomePage được import trực tiếp.

| Ranh giới | Mã và trách nhiệm |
| --- | --- |
| Layout | `frontend/src/app/router.jsx:40` dùng PublicLayout; `:83` dùng DashboardLayout dưới ProtectedRoute. |
| Auth | `frontend/src/features/auth/AuthPages.jsx:51`, `:210`, `:263`, `:329` chứa các trang form và profile; `AuthProvider.jsx:31` quản lý phiên. |
| Cinema | `frontend/src/features/cinema/CinemaListPage.jsx:11` là danh sách công khai; `AdminCinemaPages.jsx:119`, `:441` quản lý rạp và phòng/ghế. API, key cache và schema nằm trong cùng feature; xem [README cinema](../frontend/src/features/cinema/README.md). |
| Movies | `frontend/src/app/router.jsx:19`–`:20` nạp trang danh sách và chi tiết phim; `:60`–`:61` định tuyến. |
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
- **Context/session:** AuthProvider giữ session, đọc user ID từ sessionStorage và thử refresh tại `frontend/src/features/auth/AuthProvider.jsx:11`–`:25`, `:44`–`:64`; ticket context dùng state tại `frontend/src/features/tickets/TicketSession.jsx:6`.
- **Local/reducer:** `frontend/src/features/booking/BookingFlowPage.jsx:394` dùng reducer; `:38`, `:57`, `:66` lưu/khôi phục một phần dữ liệu checkout theo suất. Các form cinema dùng local state, React Hook Form và mutation (`frontend/src/features/cinema/AdminCinemaPages.jsx:1`–`:5`, `:119`–`:129`).

Luồng auth: form đăng nhập/đăng ký/xác minh hoặc trang khôi phục gọi API auth; provider xử lý phiên, refresh và logout (`frontend/src/features/auth/AuthPages.jsx:51`, `AuthProvider.jsx:31`, `auth.api.js:1`). Profile dùng schema import từ admin (`AuthPages.jsx:329`, `:345`).

Luồng account: customer vào lịch sử, query API theo page/status; chọn chi tiết theo reference code, query riêng và hỗ trợ hủy booking (`frontend/src/features/account/BookingHistoryPage.jsx:39`–`:48`, `BookingDetailPage.jsx:29`–`:53`). Trạng thái UI không thay thế kiểm tra ownership backend.

Luồng booking: sơ đồ ghế dẫn đến checkout (`frontend/src/app/router.jsx:63`–`:64`); checkout truy vấn ghế/combo, gửi create booking và xử lý payment qua mutation (`frontend/src/features/booking/BookingFlowPage.jsx:397`, `:407`, `:470`, `:557`; `frontend/src/features/booking/checkout.api.js:26`–`:36` (dòng 36 bắt đầu khai báo payment; thân hàm ở `:37`–`:54`)). Thành công thực tế của payment và backend chưa được xác minh bằng đọc mã.

Luồng tickets: trang lookup yêu cầu và xác minh mã, đưa kết quả vào ticket context rồi chuyển trang chi tiết (`frontend/src/features/tickets/TicketLookupPage.jsx:21`–`:34`). Trang chi tiết có luồng hủy guest; điều kiện UI kiểm tra mốc 120 phút (`TicketDetailPage.jsx:22`, `:39`–`:44`).


## Sơ đồ kiến trúc — đã triển khai

Sơ đồ dưới là tóm tắt đọc mã, không phải kết quả chạy. Entry/provider: `frontend/src/main.jsx:9`–`:24`, `frontend/src/app/AppProviders.jsx:5` và `frontend/src/app/router.jsx:1`–`:36`.

```mermaid
flowchart TD
  Entry[main.jsx] --> Query[QueryClientProvider]
  Query --> Auth[AuthProvider]
  Auth --> Ticket[TicketSessionProvider]
  Ticket --> Router[RouterProvider]
  Router --> Public[PublicLayout]
  Router --> Dashboard[ProtectedRoute / DashboardLayout]
  Public --> Features[auth / cinema / movies / booking / tickets / account]
  Dashboard --> Admin[admin / cinema / checkin]
  Features --> Shared[shared UI và API clients]
  Admin --> Shared
```

Cây route rút gọn theo `frontend/src/app/router.jsx:38`–`:100`; guard là kiểm tra UI, không thay thế quyền server (`frontend/src/features/auth/ProtectedRoute.jsx:4`). Bảng route ở trên mô tả đầy đủ hơn.

```mermaid
flowchart TD
  Router[Router] --> Public[PublicLayout]
  Public --> Home["/ · /cinemas · /movies · /movies/:id"]
  Public --> Auth["/login · /register · /verify-email · /forgot-password · /reset-password"]
  Public --> Account["/profile · /account/bookings · /account/bookings/:referenceCode"]
  Public --> Booking["/booking/checkout · /booking/showtimes/:showtimeId/seats"]
  Public --> Tickets["/tickets · /tickets/detail"]
  Router --> Admin["/admin · guard admin/manager/staff"]
  Admin --> AdminOnly["cinemas · rooms · users · movies · combos: admin"]
  Admin --> Management["showtimes · prices · reports · bookings: admin/manager"]
  Admin --> Checkin["checkin: manager/staff"]
```

Các lớp state được triển khai theo `frontend/src/features/cinema/cinema-list.query.js:7`, `frontend/src/features/booking/BookingFlowPage.jsx:378`–`:407`, `frontend/src/features/auth/AuthProvider.jsx:11`–`:25`, `:44`–`:64` và `frontend/src/features/tickets/TicketSession.jsx:6`.

```mermaid
flowchart LR
  URL[URL: filters / page / showtime] --> UI[Trang React]
  Context[Auth và Ticket Context] --> UI
  Local[Local state / booking reducer] --> UI
  UI --> Query[TanStack Query: server state]
  Query --> API[API HTTP]
  API --> Query
```

## API client, cache và invalidation — đã triển khai

| Phạm vi | Client / query | Invalidation / giới hạn |
| --- | --- | --- |
| Auth | `frontend/src/features/auth/auth.api.js:1`–`:20`: fetch, credentials, token tùy chọn; cinema dùng client này (`frontend/src/features/cinema/cinema.api.js:1`). | Logout xóa cache tại `frontend/src/features/auth/AuthProvider.jsx:92`–`:99`; refresh có thể xóa cache khi quyền thay đổi (`:101`–`:125`). |
| Cinema | `frontend/src/features/cinema/cinema-list.query.js:5`–`:23`; keys public/admin/lookup tại `frontend/src/features/cinema/cinema.keys.js:2`–`:18`. | `cinema.keys.js:20`–`:23` invalidates public, admin và lookup tùy chọn. |
| Checkout | `frontend/src/features/booking/checkout.api.js:1`–`:34` định nghĩa client, products, create booking; payment khai báo ở `:36`, thân tại `:37`–`:54`. | `frontend/src/features/booking/BookingFlowPage.jsx:397`–`:407` query ghế/products; `:489`–`:506` invalidates ghế sau tạo booking, `:576`–`:580` khi hold hết hạn/mất. |
| Account | `frontend/src/features/account/BookingHistoryPage.jsx:39`–`:48` dùng key theo user/page/status; chi tiết và hủy tại `frontend/src/features/account/BookingDetailPage.jsx:29`–`:53`. | Tính đầy đủ của invalidation trên mọi route chưa xác minh. |

## Booking và Flux

**Đã triển khai:** `frontend/src/app/router.jsx:63`–`:64`; reducer và query tại `frontend/src/features/booking/BookingFlowPage.jsx:378`–`:407`, tạo booking `:470`–`:506`, payment `:557`–`:584`. Payment simulator được gọi trong `frontend/src/features/booking/checkout.api.js:36`–`:54`; runtime và kết quả dịch vụ chưa được xác minh trong lần rà này.

```mermaid
flowchart LR
  Seats[Chọn ghế] --> Checkout[Combo / thông tin guest]
  Checkout --> Hold[Mutation tạo booking]
  Hold -->|thành công| Pay[Mutation payment simulator]
  Pay -->|kết quả cuối| Result[Trang kết quả]
  Pay -->|chưa xác nhận| Pending[Thông báo chờ / thử lại]
  Pay -->|hold hết hạn| Expired[Hết hạn / làm mới ghế]
```

**Đề xuất:** mở rộng Flux để chuẩn hóa action, theo dõi trạng thái và đối soát lỗi trên mọi client; đây là mô hình đề xuất, không khẳng định có Booking Context chung. Reducer cục bộ hiện có nằm ở `frontend/src/features/booking/BookingFlowPage.jsx:394`; side effect tại `:470`–`:506`, `:557`–`:584`.

```mermaid
flowchart LR
  View[View] -->|action| Dispatch[Dispatch]
  Dispatch --> Reducer[Reducer / state]
  Reducer --> View
  View --> Effect[Effect / mutation]
  Effect --> API[API]
  API -->|kết quả / lỗi| Dispatch
```

## Form, validation và xác nhận

| Form / thao tác | Mã và phạm vi đã đọc |
| --- | --- |
| Auth / profile | React Hook Form và Zod tại `frontend/src/features/auth/AuthPages.jsx:67`–`:68`, `:345`; profile schema import từ admin tại `:9`. |
| Rạp / phòng | `frontend/src/features/cinema/AdminCinemaPages.jsx:39`–`:44`; schema chia sẻ import tại `frontend/src/features/cinema/cinema.schemas.js:2`. |
| Guest checkout | `frontend/src/features/booking/BookingFlowPage.jsx:217`–`:218` dùng resolver; quyền và validation server không được chứng minh chỉ bằng form client. |
| Xóa và thay sơ đồ | `frontend/src/features/cinema/AdminCinemaPages.jsx:91`–`:100`, `:332`–`:347` hiển thị xác nhận. Các thao tác khác chưa được rà toàn diện. |

## CSR, SSR và định dạng UI

SPA mount bằng `createRoot` (`frontend/src/main.jsx:20`–`:26`); trang share là HTML dựng phía Core, xem [share-page](share-page.md) và [evidence A-12](evidence/A-12/share-page/README.md). Theo hai JSON gốc [local](evidence/A-12/share-page/csr-ssr-local.json) và [throttled](evidence/A-12/share-page/csr-ssr-local-throttled.json), trung vị FCP CSR/SSR lần lượt **378/144 ms** (10 lần) và **1848/436 ms** (5 lần, CPU 4×, Fast 3G); LCP **802/224 ms** và **2620/532 ms**. Đây là phép đo lịch sử trên máy local, hai trang nội dung khác nhau; không suy ra hiệu năng cloud. Staging và release hiện tại chưa xác minh.

`frontend/src/lib/format.js:1`–`:30` dùng `vi-VN`, VND và `Asia/Ho_Chi_Minh`; `:33`–`:80` xử lý datetime-local theo +07:00. Giá ghế dùng helper tại `frontend/src/features/booking/SeatMap.jsx:302`–`:303`, checkout tại `frontend/src/features/booking/BookingFlowPage.jsx:291`–`:294`. Tính nhất quán mọi màn hình, responsive và accessibility toàn diện chưa xác minh.

## Giới hạn đối chiếu

Đây là mô tả mã tĩnh, không phải kết quả kiểm thử mới, bằng chứng quyền backend, accessibility toàn diện hay nghiệm thu release. Bằng chứng lịch sử Role A và phạm vi kiểm tra nằm tại [S-06 Role A](evidence/S-06/role-a/README.md); đối chiếu thay đổi snapshot cũ tại [frontend-architecture-check](evidence/S-06/role-a/frontend-architecture-check.md). Hiệu năng, responsive và cloud trên SHA cuối: chưa xác minh trong lần rà này.
