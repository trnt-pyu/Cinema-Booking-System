# Kiến trúc frontend hiện tại — A12-WP1

Phạm vi là mã nguồn tại `92900f6` trên nhánh `feat/A-12-frontend-architecture`. Bảng và sơ đồ dưới đây dùng đường dẫn theo gốc repository. Các nhận định về trải nghiệm trình duyệt cần kiểm tra riêng được ghi là **chưa xác minh**.

> **Cập nhật 2026-12-17 (S-06, Role A):** tài liệu này là ảnh chụp tại `92900f6` và các số dòng bên dưới đã cũ. Trên `main` `3ba43d4` có các khác biệt chính, đã đối chiếu có số dòng tại [frontend-architecture-check.md](evidence/S-06/role-a/frontend-architecture-check.md):
> - Auth thêm `/forgot-password`, `/reset-password`; `AuthProvider` khôi phục phiên bằng user ID trong `sessionStorage` rồi refresh (mục "Không có bootstrap refresh khi mount" không còn đúng).
> - Có `/account/bookings` và `/account/bookings/:referenceCode` (yêu cầu role customer) và `/booking/checkout`; booking có `BookingFlowPage` dùng `useReducer` và lưu một phần state vào `sessionStorage` (mục 4 "chưa có UI tạo booking/thanh toán/`useReducer`" không còn đúng).
> - Admin: index dùng `DashboardPage`, bookings dùng `AdminBookingsPage`, payments và system chuyển hướng, thêm `/admin/combos`; `AdminPlaceholder` không còn phục vụ các trang đó.
> - `/booking/demo` và showcase chuyển hướng ngoài chế độ test.
> - Mục "Đề xuất / chưa triển khai" (Flux Booking) đã được triển khai một phần; bảng khoảng trống mục 7 chưa được cập nhật lại.
>
> Các mục khác chưa được rà lại; đối chiếu này là tĩnh, chỉ gồm route, state và module.

## 1. Entry, module và thành phần dùng chung

`frontend/package.json` khai báo React/React DOM 19, ES Modules, Vite, React Router và TanStack Query. `frontend/vite.config.js:1` cấu hình React, Tailwind, alias `@` và proxy API khi dev. `frontend/index.html:2` khai báo `lang="vi"`, viewport, metadata tĩnh và script module. `frontend/src/main.jsx:9` tạo một `QueryClient` và mount JSX bằng `createRoot` trong `StrictMode`. `frontend/src/app/AppProviders.jsx:5` lồng Query → Auth → Ticket Session; `RouterProvider` là con của chuỗi này.

```mermaid
flowchart TD
  Entry["index.html → main.jsx · createRoot"] --> Query["AppProviders · QueryClientProvider"]
  Query --> Auth["AuthProvider"]
  Auth --> Ticket["TicketSessionProvider"]
  Ticket --> Router["RouterProvider · router.jsx"]
  Router --> Public["PublicLayout"]
  Router --> Admin["ProtectedRoute → DashboardLayout"]
  Public --> PF["home · movies · auth · booking · tickets · showcase"]
  Admin --> AF["admin · cinema · checkin"]
  PF --> UI["components/ui · components/common"]
  AF --> UI
  PF --> API["Feature API clients · lib/api.js"]
  AF --> API
  UI --> Utils["lib/utils.js · globals.css"]
  PF --> Format["lib/format.js"]
  AF --> Format
```

| Module | Thành phần và trách nhiệm |
|---|---|
| Layouts | `frontend/src/layouts/PublicLayout.jsx:5` chứa header, điều hướng, tìm kiếm, footer và outlet. `frontend/src/layouts/DashboardLayout.jsx:12` lọc menu theo role, chọn phạm vi rạp và truyền outlet context. |
| Home | `frontend/src/features/home/HomePage.jsx:10` truy vấn health, danh sách phim theo tab, dùng lại MovieCard và MovieSearchBar. |
| Movies | `frontend/src/features/movies/MovieListPage.jsx:10` lọc và phân trang. `frontend/src/features/movies/MovieDetailPage.jsx:11` hiện phim, trailer dạng liên kết, rạp và suất chiếu. `frontend/src/features/movies/MovieFilters.jsx:1`, `frontend/src/features/movies/MovieSearchBar.jsx:1`, `frontend/src/features/movies/MovieCard.jsx:5`, `frontend/src/features/movies/MoviePoster.jsx:1` và `frontend/src/features/movies/MovieBadges.jsx:1` tách bộ lọc, tìm kiếm, thẻ phim, poster và nhãn. `frontend/src/features/movies/MoviePlaceholder.jsx:5` tồn tại nhưng không có route trong `frontend/src/app/router.jsx:31`. |
| Auth | `frontend/src/features/auth/AuthPages.jsx:55` triển khai đăng nhập, đăng ký, xác thực email và hồ sơ. `frontend/src/features/auth/AuthProvider.jsx:11` quản lý phiên, xuất hook `useAuth`. `frontend/src/features/auth/ProtectedRoute.jsx:3` kiểm tra user và role. `/cinemas` dùng `CinemaListPage` và loader nạp cache khi có query client (`frontend/src/app/router.jsx:37`). |
| Booking | `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:10` tải snapshot và giữ lựa chọn cục bộ. `frontend/src/features/booking/SeatMap.jsx:106` chuẩn hóa lựa chọn và hiển thị tổng giá. `frontend/src/features/booking/SeatMapPreview.jsx:5` dùng `DEMO_SEATS` từ `frontend/src/features/booking/seatMap.mock.js:1`. |
| Tickets | `frontend/src/features/tickets/TicketLookupPage.jsx:7` yêu cầu và xác minh OTP. `frontend/src/features/tickets/TicketDetailPage.jsx:8` đọc kết quả để hiện vé, QR và mã thủ công. `frontend/src/features/tickets/TicketSession.jsx:6` xuất provider và hook `useTicketSession`. `frontend/src/features/tickets/TicketPlaceholder.jsx:1` không có route trong `frontend/src/app/router.jsx:31`. |
| Admin | `frontend/src/features/admin/AdminMoviesPage.jsx:1` quản lý phim, `frontend/src/features/admin/AdminShowtimesPage.jsx:1` quản lý suất và trạng thái, `frontend/src/features/admin/AdminPricesPage.jsx:1` sửa giá, `frontend/src/features/admin/AdminReportsPage.jsx:1` lọc báo cáo doanh thu/lấp đầy, `frontend/src/features/admin/AdminUsersPage.jsx:1` tạo tài khoản và sửa quyền. `frontend/src/features/admin/AdminPlaceholder.jsx:3` phục vụ trang index, bookings, payments và system theo `frontend/src/app/router.jsx:64`. |
| Cinema | `frontend/src/features/cinema/AdminCinemaPages.jsx:122` quản lý cụm rạp, `AdminRoomsPage` và `SeatEditor` quản lý phòng và bố trí ghế. |
| Check-in | `frontend/src/features/checkin/CheckinPage.jsx:1` soát vé và tải danh sách suất/khán giả theo trang. `frontend/src/features/checkin/QrScanner.jsx:19` mở camera, import động jsQR và chuyển mã về trang. |
| Showcase | `frontend/src/features/showcase/UiShowcase.jsx:1` minh họa thành phần giao diện, form và dialog. |
| UI primitives | `frontend/src/components/ui/button.jsx:1` và `frontend/src/components/ui/badge.jsx:1` dùng biến thể CVA. `frontend/src/components/ui/input.jsx:1`, `frontend/src/components/ui/textarea.jsx:1`, `frontend/src/components/ui/select.jsx:1`, `frontend/src/components/ui/label.jsx:1` bọc phần tử nhập/nhãn. `frontend/src/components/ui/form.jsx:1` cung cấp Form, FormSection và FormActions. `frontend/src/components/ui/card.jsx:1`, `frontend/src/components/ui/table.jsx:1` tách cấu trúc card/bảng. `frontend/src/components/ui/dialog.jsx:6` bọc Radix Dialog. |
| Common và lib | `frontend/src/components/common/LoadingState.jsx:7` có loading/skeleton, `frontend/src/components/common/ErrorState.jsx:8` có thông báo và retry tùy chọn, `frontend/src/components/common/EmptyState.jsx:7` có trạng thái rỗng, `frontend/src/components/common/DemoButton.jsx:3` chuyển biến thể sang Button. `frontend/src/lib/utils.js:8` gộp lớp Tailwind bằng clsx và tailwind-merge, `frontend/src/lib/format.js:1` xử lý VND và ngày giờ, `frontend/src/lib/api.js:2` đọc health. |

Hai barrel file `frontend/src/features/admin/index.js:1` và `frontend/src/features/movies/index.js:1` re-export các trang/thành phần. Router import trực tiếp module đích. Các hook chia sẻ như `useAuth` và `useTicketSession` nằm trong feature sở hữu state.

### Tuyến và phân quyền

`frontend/src/app/router.jsx:8` dùng `React.lazy` với import động và `withSuspense` với `LoadingState`. Home, PublicLayout và ProtectedRoute được import trực tiếp. `createAppRoutes` tạo cây route object lồng nhau cho `createBrowserRouter`. `frontend/src/features/auth/ProtectedRoute.jsx:3` chuyển khách chưa đăng nhập tới `/login`, giữ pathname và search trong navigation state, và hiện alert khi sai role. `AuthForm` chỉ điều hướng trở lại đường dẫn nội bộ đã kiểm tra. Menu dashboard lọc bằng `item.roles.includes(currentRole)` tại `frontend/src/layouts/DashboardLayout.jsx:125`.

`/cinemas` là tuyến đầu tiên có loader. Chọn tuyến này vì danh sách là dữ liệu công khai, chỉ đọc, lấy bộ lọc từ URL và không cần phiên đăng nhập. Loader dùng `ensureQueryData` với cùng QueryClient, khóa và hàm truy vấn của trang. Dữ liệu mới được dùng lại trong 30 giây hoặc đến khi bị vô hiệu hóa. Khi API lỗi, trang vẫn hiển thị nút thử lại. Các tuyến khác tiếp tục tải dữ liệu trong component.

```mermaid
flowchart TD
  R["createBrowserRouter · routes"] --> P["PublicLayout"]
  R --> A["/admin · ProtectedRoute · admin, manager, staff → DashboardLayout"]
  P --> H["/ · HomePage"]
  P --> C["/cinemas · CinemaListPage"]
  P --> L["/login · /register · /verify-email"]
  P --> PR["/profile · ProtectedRoute · mọi user đã đăng nhập"]
  P --> M["/movies · /movies/:id"]
  P --> B["/booking/demo · /booking/showtimes/:showtimeId/seats"]
  P --> T["/tickets · /tickets/detail"]
  P --> U["/ui-showcase"]
  P --> N["* · 404"]
  A --> I["index · AdminPlaceholder · admin, manager, staff"]
  A --> AO["cinemas · rooms · users · movies · admin"]
  A --> AP["payments · system · AdminPlaceholder · admin"]
  A --> AM["showtimes · prices · reports · admin, manager"]
  A --> AB["bookings · AdminPlaceholder · admin, manager"]
  A --> CK["checkin · manager, staff"]
```

## 2. Vị trí state và vòng đời

```mermaid
flowchart LR
  S["Server state · frontend/src/main.jsx · TanStack Query"] --> SQ["frontend/src/features/movies/MovieListPage.jsx · frontend/src/features/booking/ShowtimeSeatMapPage.jsx"]
  S --> SL["Fetch và state cục bộ · frontend/src/features/checkin/CheckinPage.jsx · frontend/src/features/movies/MovieSearchBar.jsx"]
  U["URL · frontend/src/app/router.jsx"] --> UP["Params · frontend/src/features/movies/MovieDetailPage.jsx · frontend/src/features/booking/ShowtimeSeatMapPage.jsx"]
  U --> US["Search params · frontend/src/features/movies/MovieListPage.jsx · frontend/src/features/cinema/AdminCinemaPages.jsx"]
  C["Context · frontend/src/app/AppProviders.jsx"] --> AC["frontend/src/features/auth/AuthProvider.jsx"]
  C --> TC["frontend/src/features/tickets/TicketSession.jsx"]
  C --> OC["Outlet context · frontend/src/layouts/DashboardLayout.jsx"]
  L["Local state"] --> LS["Ghế chọn · frontend/src/features/booking/ShowtimeSeatMapPage.jsx · frontend/src/features/booking/SeatMapPreview.jsx"]
  L --> LF["Menu và tìm kiếm · frontend/src/layouts/PublicLayout.jsx · form · frontend/src/features/admin/AdminMoviesPage.jsx"]
```

- `frontend/src/features/auth/AuthProvider.jsx:11` khởi tạo `session=null`, dùng ref đếm phiên và hàng đợi promise, dùng Web Locks nếu có. Login lấy token và hồ sơ. Refresh hẹn giờ khi đã có token, so sánh user/role/rạp. Không có bootstrap refresh khi mount với session rỗng. `frontend/src/features/admin/admin.api.js:7` giữ bản sao token trong biến module và có state mock `localMovies`, `localShowtimes`. `frontend/src/features/tickets/TicketSession.jsx:6` khởi tạo `verifiedData=null` và memo hóa context value. `TicketLookupPage` ghi kết quả, `TicketDetailPage` có nút xóa. `AuthProvider.logout` chỉ xóa trạng thái auth, token admin và QueryClient, không xóa ticket context.
- `frontend/src/features/movies/MovieListPage.jsx:24` đồng bộ hai chiều các tham số `status/search/q/genre/format/cinemaId/date/page` với local filters. `frontend/src/features/cinema/AdminCinemaPages.jsx:426` đọc và cập nhật `cinemaId` và `page` ở trang phòng. `frontend/src/layouts/DashboardLayout.jsx:206` truyền role và phạm vi rạp qua Outlet, đổi key theo role/rạp. Navigation state của auth chứa đích quay lại và dữ liệu chuyển giữa các bước, theo `ProtectedRoute` và `AuthForm` ở mục trên.
- `frontend/src/features/movies/MovieCard.jsx:5` dựng thẻ từ props. `frontend/src/features/booking/SeatMap.jsx:106` giữ logic sửa lựa chọn trong effect và sự kiện. Từ mã nguồn, `AuthProvider` tạo object value mới mỗi lần render, `MovieDetailPage` cập nhật đồng hồ mỗi giây, và `MovieListPage` duy trì hai bản bộ lọc. Đây là điểm có thể gây render hoặc điều hướng thừa. Tần suất và chi phí thực tế **chưa xác minh** bằng React Profiler.

| Effect trong mã ứng dụng | Side effect, cleanup và giới hạn |
|---|---|
| `frontend/src/features/auth/AuthProvider.jsx:47` | Hẹn refresh và tải hồ sơ, cleanup `clearTimeout`. Kiểm tra version trước/sau request. Cleanup không abort request đã bắt đầu. |
| `frontend/src/features/movies/MovieListPage.jsx:24` và `frontend/src/features/movies/MovieListPage.jsx:59` | URL → local filters có kiểm tra thay đổi, local filters → `setSearchParams` với `replace`. Không cấp tài nguyên cần cleanup. Cần kiểm tra back/forward khi hai nguồn cùng đổi. |
| `frontend/src/features/movies/MovieDetailPage.jsx:39` | Interval 1 giây cho đồng hồ so sánh giờ chiếu, cleanup `clearInterval`. |
| `frontend/src/features/movies/MovieSearchBar.jsx:19` | Debounce 300 ms, cleanup `clearTimeout`. Request đã gửi không có abort hoặc chặn response đến sai thứ tự. |
| `frontend/src/features/movies/MovieSearchBar.jsx:50` và `frontend/src/features/movies/MovieSearchBar.jsx:55` | Cuộn lựa chọn đang active, không cấp tài nguyên. Listener `mousedown` ngoài vùng tìm kiếm được gỡ khi unmount. |
| `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:23` | Reset lựa chọn khi snapshot rỗng. Không cấp tài nguyên. Query riêng truyền AbortSignal và đặt lịch làm mới. |
| `frontend/src/features/booking/SeatMap.jsx:106` | Reconcile ID theo nhóm ghế hợp lệ, gọi callback khi danh sách đổi. Không cấp tài nguyên. |
| `frontend/src/features/checkin/CheckinPage.jsx:43`, `frontend/src/features/checkin/CheckinPage.jsx:54` và `frontend/src/features/checkin/CheckinPage.jsx:70` | Mounted ref đổi về false khi unmount. Hai effect tải suất/khán giả có cờ live và abort khi dependency đổi hoặc unmount. Submit kiểm tra mounted trước khi cập nhật kết quả. |
| `frontend/src/features/checkin/QrScanner.jsx:19` | Cleanup gọi `stop` để hủy animation frame, dừng tracks và tháo stream; `start` dừng tracks nếu stream đến sau khi phiên đóng. |
| `frontend/src/components/ui/dialog.jsx:9` | `useLayoutEffect` ghi nhớ focus qua listener `focusin` khi dialog đóng, cleanup gỡ listener. Khi đóng, callback khôi phục focus về phần tử cũ hoặc tổ tiên còn gắn DOM. |

## 3. API client, Query cache và invalidation

`frontend/src/main.jsx:9` đặt `retry: false`, `refetchOnWindowFocus: false`, không đặt `staleTime` toàn cục (TanStack Query mặc định coi dữ liệu stale ngay). Hai trang phim đặt `staleTime: 5 * 60 * 1000` riêng cho `['cinemas']`. `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:13` đặt `gcTime: 0`, luôn refetch khi mount/focus, poll 30 giây khi hiển thị, có làm mới thủ công; lỗi refetch thay giao diện chọn ghế bằng báo lỗi. `frontend/src/features/booking/seat-map.api.js:13` dùng `cache: 'no-store'` và nhận signal.

| Client | Phạm vi và liên hệ cache |
|---|---|
| `frontend/src/features/auth/auth.api.js:3` | `request` gửi credentials, Bearer tùy chọn, bóc envelope hoặc trả raw. `authRequest` dùng POST cho auth. Profile và admin users có key bên dưới, login/refresh/logout chạy trực tiếp. |
| `frontend/src/features/movies/movie.api.js:270` | `getMovies`, `getMovieById`, `getShowtimes`, `getCinemas` cấp dữ liệu cho home, movies và danh sách tham chiếu admin. `searchMovies` là fetch trực tiếp từ `MovieSearchBar`. |
| `frontend/src/features/admin/admin.api.js:69` | Movie CRUD, showtimes, status, prices, rooms, reports. Bearer cho ghi và báo cáo, fallback có điều kiện test/demo. Key do trang quản trị khai báo. |
| `frontend/src/features/cinema/cinema.api.js:2` | Dùng auth request cho CRUD rạp/phòng và thay sơ đồ ghế. `allCinemas` ghép mọi trang, tách khỏi danh sách phân trang. |
| `frontend/src/features/booking/seat-map.api.js:13` | GET `/showtimes/:showtimeId/seats`, key `showtime-seats`. |
| `frontend/src/features/tickets/ticket.api.js:4` | POST yêu cầu/xác minh OTP, `no-store`. Không dùng Query key, UI giữ kết quả trong Ticket Session. |
| `frontend/src/features/checkin/checkin.api.js:17` | Bearer, `no-store`, submit check-in và đọc suất/khán giả. Không dùng Query key, `CheckinPage` đổi revision để tải lại; có giữ snapshot khi lỗi tạm thời. |
| `frontend/src/lib/api.js:2` | `getHealth` cấp `['health']` cho HomePage. |

Các hàng dưới liệt kê tất cả key ở mã chạy ứng dụng và invalidation tường minh. Dấu “—” chỉ không có invalidation theo key. Mọi key còn chịu xóa cache toàn cục khi logout, refresh lỗi hoặc refresh đổi quyền (trường hợp đổi quyền gọi `cancelQueries` trước), tại `frontend/src/features/auth/AuthProvider.jsx:40`.

Cập nhật cùng PR này: khóa của cụm rạp nay nằm trong `frontend/src/features/cinema/cinema.keys.js`, tách thành khóa công khai và khóa quản trị, và mọi mutation vô hiệu hóa cả hai. Các dòng `['cinemas', ...]` trong bảng dưới là hiện trạng lúc audit, trước thay đổi này.

| Query key | Nơi đọc | Invalidation tường minh và rủi ro |
|---|---|---|
| `['health']`, `['home-movies', activeTab]` | `frontend/src/features/home/HomePage.jsx:15` | —. Danh sách home không được invalidation bởi movie CRUD. |
| `['movies', filters]` | `frontend/src/features/movies/MovieListPage.jsx:79` | `frontend/src/features/admin/AdminMoviesPage.jsx:52` invalidate prefix `['movies']` khi tạo/sửa/xóa. |
| `['movie', id]` | `frontend/src/features/movies/MovieDetailPage.jsx:50` | —. Chi tiết có thể còn dữ liệu cũ sau CRUD. |
| `['showtimes', id, selectedCinemaId, selectedDate]` | `frontend/src/features/movies/MovieDetailPage.jsx:66` | `frontend/src/features/admin/AdminShowtimesPage.jsx:85` invalidate `['showtimes']` khi tạo/chuyển trạng thái. Mutation giá không invalidate nhóm này. |
| `['cinemas']` | `frontend/src/features/movies/MovieListPage.jsx:86`, `frontend/src/features/movies/MovieDetailPage.jsx:56`, `frontend/src/features/admin/AdminShowtimesPage.jsx:45`, `frontend/src/features/admin/AdminReportsPage.jsx:36` | Bốn nơi cùng gọi `getCinemas`. Mutation rạp vô hiệu hóa chính xác cache tra cứu này qua `cinemaLookupKeys.cinemas`. |
| `adminCinemaKeys.list({ page, limit: 10, q: '' })` | `frontend/src/features/cinema/AdminCinemaPages.jsx:126`, `frontend/src/features/cinema/AdminCinemaPages.jsx:471` | Hai màn hình quản trị dùng chung `cinemaApi.cinemas`. Danh sách công khai dùng `publicCinemaKeys.list(params)`. Các khóa nằm trong `frontend/src/features/cinema/cinema.keys.js`. |
| `['cinemas-all']`, `['admin-users-cinemas']` | `frontend/src/layouts/DashboardLayout.jsx:17`, `frontend/src/features/admin/AdminUsersPage.jsx:42` | Cùng gọi `allCinemas`. Mutation rạp vô hiệu hóa cả hai khóa. |
| `adminCinemaKeys.rooms(cinemaId)`, `['rooms', formCinemaId]` | `frontend/src/features/cinema/AdminCinemaPages.jsx:475`, `frontend/src/features/admin/AdminShowtimesPage.jsx:78` | Mutation phòng vô hiệu hóa cache quản trị và khóa tra cứu phòng của rạp hiện tại. |
| `adminCinemaKeys.seats(roomId)` | `frontend/src/features/cinema/AdminCinemaPages.jsx:480` | `SeatEditor` vô hiệu hóa cache sơ đồ ghế của phòng sau khi lưu. |
| `['showtime-seats', showtimeId]` | `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:13` | —. Làm mới qua mount, focus, poll, nút refetch. |
| `['profile', user?.id]` | `frontend/src/features/auth/AuthPages.jsx:198` | —. Có ID người dùng và chỉ bật khi có token. |
| `['admin-users', page]` | `frontend/src/features/admin/AdminUsersPage.jsx:41` | Tạo tài khoản/sửa quyền invalidate prefix ở dòng 43–44. |
| `['admin-movies', statusFilter, searchTerm]` | `frontend/src/features/admin/AdminMoviesPage.jsx:44` | Cùng trang invalidate prefix khi tạo/sửa/xóa ở dòng 54, 65, 77. |
| `['admin-movies-all']`, `['admin-movies-list']` | `frontend/src/features/admin/AdminShowtimesPage.jsx:37`, `frontend/src/features/admin/AdminReportsPage.jsx:41` | —. Prefix `['admin-movies']` không khớp hai key này. |
| `['admin-showtimes', effectiveCinemaId, selectedMovieId, statusFilter]` | `frontend/src/features/admin/AdminShowtimesPage.jsx:50` | Tạo/chuyển trạng thái ở dòng 87, 106 và lưu giá tại `frontend/src/features/admin/AdminPricesPage.jsx:37`. |
| `['admin-showtimes-prices', effectiveCinemaId]` | `frontend/src/features/admin/AdminPricesPage.jsx:28` | Lưu giá ở dòng 36. Tạo/chuyển trạng thái suất không invalidate nhóm này. |
| `['report-revenue', effectiveCinemaId, selectedMovieId, startDate, endDate, currentRole]`, `['report-occupancy', effectiveCinemaId, selectedMovieId, startDate, endDate, currentRole]` | `frontend/src/features/admin/AdminReportsPage.jsx:50` và `frontend/src/features/admin/AdminReportsPage.jsx:66` | —. Có role/phạm vi lọc, không có ID user. Phụ thuộc cache clear khi phiên/quyền đổi. |

Rà `queryKey|invalidateQueries|setQueryData|removeQueries|\.clear\(` trong thư mục frontend/src cho thấy các lần `setQueryData` chỉ tạo dữ liệu test ở `frontend/src/features/auth/auth.session.test.jsx:29`, `frontend/src/features/auth/auth.cookie-session.test.jsx:28` và `frontend/src/features/admin/AdminUsersPage.test.jsx:53`. Không có `removeQueries` trong mã được rà.

## 4. Booking hiện tại và đề xuất Flux

Trên baseline của main, sơ đồ ghế **chỉ đọc đối với máy chủ**. Người dùng vẫn chọn/bỏ chọn cục bộ, xem ghế đôi hợp lệ và tổng dự kiến. Route thật chỉ gọi GET, route demo dùng mock. Chưa có UI tạo booking hoặc thanh toán, Booking Context hay `useReducer`. Các trang admin bookings/payments vẫn là placeholder. Bằng chứng là `frontend/src/app/router.jsx:42`, `frontend/src/app/router.jsx:66`, `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:10`, `frontend/src/features/booking/SeatMap.jsx:106`, `frontend/src/features/booking/seat-map.api.js:13` và `frontend/src/features/booking/SeatMapPreview.jsx:5`.

```mermaid
flowchart LR
  UI["SeatMap · thao tác chọn ghế tại trình duyệt"] --> Selection["selectedSeatIds · local state"]
  Selection --> Render["SeatMap và SelectedSeatsSummary"]
  API["GET /api/v1/showtimes/:showtimeId/seats"] --> Q["Query snapshot · ShowtimeSeatMapPage"]
  Q --> Render
  Q --> Selection
```

### Đề xuất / chưa triển khai

Các tên dưới đây là trạng thái và action UI đề xuất. Hợp đồng dùng để đối chiếu là `docs/api-contract.md:305` (Booking), `docs/api-contract.md:341` (Payment), `docs/api-contract.md:473` và `docs/api-contract.md:525` (payload, quyền và idempotency).

```mermaid
flowchart TD
  View["UI · thao tác, kết quả API hoặc timeout"] --> Dispatch["dispatch action"]
  Dispatch --> Reducer["Booking Context + useReducer · đề xuất"]
  Reducer --> View
  Reducer -.-> I["idle"]
  I -->|"SELECT_SEATS"| S["seatsSelected"]
  S -->|"CLEAR_SELECTION"| I
  S -->|"REQUEST_HOLD · POST /api/v1/bookings"| H["holding"]
  H -->|"HOLD_SUCCEEDED · lưu bookingId và holdExpiresAt"| D["held"]
  H -->|"HOLD_REJECTED"| F["failed"]
  D -->|"PAY_REQUESTED · POST /api/v1/payments/process"| P["paying"]
  D -->|"HOLD_EXPIRED"| E["expired"]
  D -->|"RELEASE_SUCCEEDED · DELETE /api/v1/bookings/:id/hold"| I
  P -->|"PAYMENT_PENDING hoặc kết quả chưa rõ"| P
  P -->|"BOOKING_CONFIRMED · xác nhận hoàn tất"| C["confirmed"]
  P -->|"HOLD_EXPIRED_CONFIRMED"| E
  P -->|"PAYMENT_FAILED hoặc REFUNDED"| F
  E -->|"RESET"| I
  F -->|"RESET"| I
```

Đề xuất chạy I/O bên ngoài reducer rồi dispatch kết quả. Khi tạo hold, gửi `showtimeId`, `seatIds`, `combos` và `guestInfo` nếu là Guest, với `Idempotency-Key` dạng UUID. Server chốt giá và thời hạn giữ 10 phút. Customer dùng JWT, Guest giữ checkout token trong bộ nhớ và dùng `X-Guest-Checkout-Token` cho thanh toán/giải phóng hold. Retry cùng payload dùng lại key tương ứng của từng thao tác. Thanh toán dùng `bookingId`, `paymentMethod` và `Idempotency-Key`; chỉ chuyển `confirmed` khi xác nhận hoàn tất. Với kết quả chưa rõ, Customer có thể đọc `GET /api/v1/payments/:bookingId`; Guest retry cùng request khi token còn hạn và dùng OTP Tickets để tra cứu vé đã xác nhận sau đó. Khi hết hạn trong lúc payment đang chờ, cần đối soát kết quả trước khi kết luận. Đối chiếu `docs/api-contract.md:473`, `docs/api-contract.md:525` và `docs/api-contract.md:351`.

## 5. Form, validation và xác nhận thao tác

| Form hoặc nhóm input | Kiểm tra và hiển thị lỗi |
|---|---|
| `frontend/src/features/auth/AuthPages.jsx:55` | `AuthForm` chọn schema Zod cho login/register/verify qua `useForm` + `zodResolver`. Lỗi schema gắn với Input, lỗi server ở alert chung. |
| `frontend/src/features/cinema/AdminCinemaPages.jsx:39` | `EntryForm` thêm/sửa rạp và phòng dùng RHF + Zod, lỗi name/address cạnh trường, lỗi mutation qua Notice. |
| `frontend/src/features/cinema/AdminCinemaPages.jsx:236` | `SeatEditor` là nhóm input và nút lưu, không có thẻ form hay RHF. Kiểm tra thủ công, lỗi chung. Xóa ghế/cặp sửa draft cục bộ trước khi lưu sơ đồ. |
| `frontend/src/features/admin/AdminMoviesPage.jsx:301`, `frontend/src/features/admin/AdminShowtimesPage.jsx:412` | Form thủ công, lỗi client cạnh một số trường và lỗi server ở vùng form. |
| `frontend/src/features/admin/AdminPricesPage.jsx:237` | Form thủ công, kiểm tra giá và hiện lỗi chung. |
| `frontend/src/features/admin/AdminUsersPage.jsx:16` và `frontend/src/features/admin/AdminUsersPage.jsx:48` | Form sửa quyền và tạo tài khoản quản lý dùng state, submit handler và lỗi mutation. |
| `frontend/src/features/tickets/TicketLookupPage.jsx:46` và `frontend/src/features/tickets/TicketLookupPage.jsx:67` | Hai form yêu cầu và xác minh OTP, state cục bộ, ràng buộc input và phản hồi API. |
| `frontend/src/features/movies/MovieSearchBar.jsx:86`, `frontend/src/layouts/PublicLayout.jsx:75` | Form tìm kiếm có submit riêng, không dùng RHF. |
| `frontend/src/features/checkin/CheckinPage.jsx:100`, `frontend/src/features/showcase/UiShowcase.jsx:170` | Dùng wrapper `Form` ở `frontend/src/components/ui/form.jsx:10` (có `noValidate`), state/handler thủ công. Check-in kiểm tra mã trong `frontend/src/features/checkin/checkin.api.js:3`. Showcase minh họa form. |

Schema client nằm ở `frontend/src/features/auth/auth.schemas.js` và `frontend/src/features/cinema/cinema.schemas.js`. Test đối chiếu trực tiếp cả hai bộ quy tắc. Các khác biệt về độ dài tối đa (mật khẩu 128, email 254) và mật khẩu có ký tự xuống dòng đã được đưa về khớp backend; còn lại là khác biệt có chủ đích: backend từ chối trường thừa và nhận cập nhật rạp một phần, trong khi form chỉ gửi bản đầy đủ. Backend tự xác thực payload ở `backend/src/modules/auth/auth.controller.js:39` với `backend/src/modules/auth/auth.validation.js:1` và `backend/src/modules/cinema/cinema.controller.js:75` với `backend/src/modules/cinema/cinema.schema.js:1`. Kiểm tra server gồm cả các luồng thủ công, ví dụ `backend/src/modules/movie/movie.controller.js:102` và `backend/src/modules/showtime/showtime.controller.js:131`. Quyền ghi rạp và lịch được kiểm tra bằng middleware server ở `backend/src/modules/cinema/cinema.routes.js:18` và `backend/src/modules/showtime/showtime.routes.js:22`. Client guard và validation phục vụ UI; server kiểm tra độc lập.

| Xác nhận | Hiện trạng |
|---|---|
| Xóa phim | Dialog xác nhận trước khi gọi mutation tại `frontend/src/features/admin/AdminMoviesPage.jsx:486`. |
| Xóa rạp/phòng | `ConfirmDelete` trong `frontend/src/features/cinema/AdminCinemaPages.jsx` hiện tên và cảnh báo không thể hoàn tác. |
| Thay sơ đồ ghế | `SeatEditor` trong cùng tệp yêu cầu xác nhận khi phòng đã có sơ đồ và cảnh báo ghế bị bỏ sẽ bị xóa. |
| Cập nhật quyền | Dialog báo phiên của tài khoản sẽ bị thu hồi trước khi lưu ở `frontend/src/features/admin/AdminUsersPage.jsx:26`. |
| Demo | Dialog minh họa xác nhận tại `frontend/src/features/showcase/UiShowcase.jsx:310`. |
| Thao tác còn thiếu bước xác nhận riêng | Chuyển trạng thái suất gọi mutate ngay tại `frontend/src/features/admin/AdminShowtimesPage.jsx:346`. Nút submit check-in thực hiện soát vé một lần ở `frontend/src/features/checkin/CheckinPage.jsx:88`. |

## 6. CSR, SSR và UI compliance

Frontend hiện là SPA CSR. `frontend/index.html:17` cung cấp root rỗng; `frontend/src/main.jsx:18` mount bằng `createRoot`. `frontend/package.json` và `frontend/vite.config.js:6` dùng build Vite client thông thường. Staging copy bản build `dist` ở `deploy/staging/Dockerfile:29` và phục vụ file tĩnh, trả `public/index.html` cho SPA navigation ở `deploy/staging/server.mjs:75`. Đã rà tên file được Git theo dõi liên quan SSR/share và tìm `hydrateRoot`, `renderToString`, `renderToPipeableStream`, `renderToReadableStream`, `entry-server`, `og:title`, `og:image`, `--ssr`, `prerender` trong frontend, backend và deploy, bỏ lockfile frontend. Không thấy entry SSR, trang share render server hoặc metadata theo từng phim trong cây route `frontend/src/app/router.jsx:31`. Ghi chú: đoạn rà soát trên mô tả cây frontend trước commit thêm trang chia sẻ cùng PR này. Trang chia sẻ phim phía máy chủ nay nằm ở backend, không ở frontend: `GET /share/movies/:id` trong `backend/src/modules/share/` (xem [share-page.md](share-page.md)); SPA vẫn là CSR. Kiểm tra bằng supertest với service giả; đã chạy thật với PostgreSQL, Vite proxy và Chrome (tắt JavaScript, XSS, CSP) và đo CSR so với SSR cục bộ, xem [docs/evidence/A-12/share-page](evidence/A-12/share-page/README.md); staging **chưa xác minh** và cần Role D sửa `deploy/staging/server.mjs`, `deploy/staging/config.mjs`.

| Hạng mục UI | Bằng chứng từ mã và giới hạn |
|---|---|
| HTML5, bố cục | `frontend/src/layouts/PublicLayout.jsx:37` có header/nav/main/footer và giao diện desktop từ `lg`. `frontend/src/layouts/DashboardLayout.jsx:62` đổi hướng flex ở `md`, sidebar sticky desktop và drawer mobile. `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:60` dùng Grid một cột, hai cột từ `lg`. Hiển thị tại 360/768/1280 và desktop admin **chưa xác minh** trong trình duyệt. |
| Tailwind và shadcn/ui | `frontend/components.json` khai báo shadcn kiểu new-york, JSX, không RSC. `frontend/src/styles/globals.css:1` khai báo font stack Inter/system, token màu/radius. Primitive có lớp nhất quán nhưng `frontend/src/features/admin/AdminMoviesPage.jsx:301` và `frontend/src/features/movies/MovieSearchBar.jsx:86` còn nhiều control tự viết. |
| Bàn phím, focus và nhãn | `frontend/src/features/movies/MovieSearchBar.jsx:94` có xử lý phím mũi tên, Enter, Escape và thuộc tính combobox. `frontend/src/components/ui/dialog.jsx:25` trả focus khi đóng. `frontend/src/components/ui/input.jsx:1` liên kết label và trạng thái lỗi. `frontend/src/features/movies/MoviePoster.jsx:15` và `frontend/src/features/tickets/TicketDetailPage.jsx:39` có alt cho ảnh. `frontend/src/layouts/PublicLayout.jsx:25` có skip link. Toàn bộ tab order, focus, screen reader và độ tương phản **chưa xác minh**. |
| Loading, success, error, empty | Shared components ở mục 1. `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:39` phân nhánh loading/error/empty và thông báo refresh thành công. `frontend/src/features/checkin/CheckinPage.jsx:105` dùng alert lỗi, status thành công và trạng thái danh sách. Tính nhất quán mọi route **chưa xác minh**. |
| Tiếng Việt | `frontend/index.html:2` khai báo ngôn ngữ và UTF-8. Thông báo auth/seat map có dấu, ví dụ `frontend/src/features/auth/AuthPages.jsx:34` và `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:39`. Nút đóng dialog có `aria-label="Đóng"` ở `frontend/src/components/ui/dialog.jsx:57`. Fallback `N/A` nằm ở `frontend/src/lib/format.js:19`. |

### Định dạng ngày, giờ và tiền

| Vị trí | Cách định dạng |
|---|---|
| `frontend/src/lib/format.js:1` | `formatVnd` dùng Intl vi-VN/VND, 0 số thập phân. Các hàm ngày/giờ chỉ định Asia/Ho_Chi_Minh. Có helper riêng cho datetime-local và parse sang ISO theo +07:00. |
| `frontend/src/features/booking/SeatMap.jsx:179` và `frontend/src/features/booking/SeatMap.jsx:267` | Giá nhóm ghế và tổng dùng `formatVnd`. |
| `frontend/src/features/movies/MovieDetailPage.jsx:347` | Giờ suất dùng `formatVietnamTime`, giá thấp nhất dùng `formatVnd`. |
| `frontend/src/features/admin/AdminShowtimesPage.jsx:66` và `frontend/src/features/admin/AdminShowtimesPage.jsx:327` | Dùng helper ngày giờ cho mặc định datetime-local, serialize giờ nhập và hiển thị khoảng chiếu; giá dùng `formatVnd`. |
| `frontend/src/features/admin/AdminPricesPage.jsx:119` và `frontend/src/features/admin/AdminPricesPage.jsx:175` | Bảng giá thật dùng helper ngày/giờ/VND. Chín giá tham khảo ghi cứng ký hiệu ₫. |
| `frontend/src/features/admin/AdminReportsPage.jsx:9`, `frontend/src/features/admin/AdminReportsPage.jsx:182` và `frontend/src/features/admin/AdminReportsPage.jsx:360` | Tự dùng Intl en-US theo múi giờ Việt Nam cho input ngày. Tổng và breakdown doanh thu dùng `formatVnd`, giờ/ngày suất dùng helper. |
| `frontend/src/features/tickets/TicketDetailPage.jsx:4`, `frontend/src/features/checkin/CheckinPage.jsx:17` | Hai formatter Intl vi-VN/Asia/Ho_Chi_Minh riêng. Trang vé format giờ chiếu, check-in format giờ chiếu và giờ soát. |
| `frontend/src/features/movies/MovieDetailPage.jsx:15` | Dropdown tạo ngày bằng locale en-CA với múi giờ Việt Nam, nhưng nhãn ngày/thứ và phép cộng ngày dựa theo timezone máy. Có thể lệch ngày giữa nhãn và query với thiết bị ngoài Việt Nam; chưa chạy kiểm tra timezone. |
| `frontend/src/features/movies/MovieCard.jsx:70`, `frontend/src/features/movies/MovieDetailPage.jsx:216`, `frontend/src/features/admin/AdminMoviesPage.jsx:255` | Hiện `releaseDate` thô. Mặc định tạo phim ở `frontend/src/features/admin/AdminMoviesPage.jsx:25` và fallback ở `frontend/src/features/admin/admin.api.js:109` cắt ngày từ ISO UTC. Fallback suất ở `frontend/src/features/admin/admin.api.js:246` serialize giờ kết thúc sang UTC ISO. |
| `frontend/src/features/showcase/UiShowcase.jsx:263` | Doanh thu mẫu ghi cứng `45.2M VNĐ`. |

## 7. Khoảng trống so với yêu cầu #118

S/M/L là ước lượng sơ bộ phạm vi thay đổi. Trạng thái dựa trên mã nguồn và phạm vi đã đọc.

| Yêu cầu | Trạng thái | Bằng chứng | Việc tiếp theo |
|---|---|---|---|
| React 19, SPA, Vite, JSX, ES Modules | Đạt | `frontend/package.json`, `frontend/src/main.jsx:18`, `frontend/vite.config.js:6` | S · Duy trì entry CSR. |
| Chia module, tái sử dụng, purity | Một phần | `frontend/src/features/movies/MovieCard.jsx:5`, `frontend/src/features/booking/SeatMap.jsx:106`, `frontend/src/components/ui/button.jsx:1`, `frontend/src/features/auth/AuthProvider.jsx:72`. Hook dùng chung hiện đồng vị trí trong feature. | M · Tách logic dùng lặp và rà purity theo component. |
| Lifecycle và cleanup | Một phần | `frontend/src/features/movies/MovieSearchBar.jsx:19`, `frontend/src/features/checkin/CheckinPage.jsx:54`, `frontend/src/features/auth/AuthProvider.jsx:47` | M · Hủy/chặn fetch cũ ở tìm kiếm, rà phiên refresh đang chạy khi unmount. |
| Render không cần thiết | Chưa xác minh | `frontend/src/features/movies/MovieDetailPage.jsx:39`, `frontend/src/features/auth/AuthProvider.jsx:72` | S · Dùng Profiler kiểm tra commit mỗi giây và lượt render của consumer. |
| Provider và khởi tạo state | Một phần | `frontend/src/app/AppProviders.jsx:5`, `frontend/src/features/auth/AuthProvider.jsx:13`, `frontend/src/features/tickets/TicketSession.jsx:6` | M · Chốt hành vi bootstrap phiên sau reload và thời điểm xóa ticket state. |
| Data Router và tuyến lồng | Đạt | `frontend/src/app/router.jsx:31` | S · Giữ cây route làm nguồn đối chiếu điều hướng. |
| Data Router loader/action nơi phù hợp | Một phần | `frontend/src/app/router.jsx`, `frontend/src/app/router.integration.test.jsx` | M · Đã thử loader ở danh sách rạp công khai. Đánh giá nhu cầu loader/action ở tuyến khác. |
| Protected route và menu theo role | Đạt | `frontend/src/features/auth/ProtectedRoute.jsx:3`, `frontend/src/layouts/DashboardLayout.jsx:125` | S · Rà tính đồng bộ khi thêm route mới. |
| Phân lớp server, URL, Context và local | Một phần | `frontend/src/features/movies/MovieListPage.jsx:24`, `frontend/src/features/movies/MovieListPage.jsx:59`, `frontend/src/features/checkin/CheckinPage.jsx:54` | M · Dùng một nguồn cho filters và quyết định chính sách cache check-in. |
| Query keys, invalidation, stale data | Một phần | `frontend/src/features/cinema/cinema.keys.js`, `frontend/src/features/cinema/cinema.ui.test.jsx` | M · Tách khóa rạp công khai và quản trị, vô hiệu hóa cả hai sau mutation. Rà các cache danh sách/chi tiết ngoài cụm rạp. |
| Flux Booking, Context và useReducer | Chưa có | `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:10`, `frontend/src/app/router.jsx:42`, `frontend/src/app/AppProviders.jsx:5` | L · Triển khai state transition, hold, payment và recovery theo hợp đồng. |
| RHF + Zod và lỗi theo trường | Một phần | `frontend/src/features/auth/auth.ui.test.jsx`, `frontend/src/features/cinema/cinema.ui.test.jsx`, `frontend/src/lib/form-errors.js` | M · Form auth và rạp/phòng ánh xạ lỗi server theo trường. Chuẩn hóa các form ghi còn lại. |
| Validation độc lập ở server | Đạt | Ví dụ `backend/src/modules/auth/auth.controller.js:39`, `backend/src/modules/cinema/cinema.controller.js:75`, `backend/src/modules/cinema/cinema.routes.js:18` | S · Duy trì kiểm tra schema/quyền tại endpoint ghi. |
| Schema dùng chung frontend/backend | Một phần | `frontend/src/features/auth/auth.schema-parity.test.js` | M · Test đối chiếu schema thật và ghi nhận sai khác. Chốt quy tắc trước khi chia sẻ schema DTO. |
| SPA giữ CSR | Đạt | `frontend/src/main.jsx:18`, `deploy/staging/server.mjs:86` | S · Giữ fallback SPA cho tuyến CSR. |
| SSR/share page | Một phần | `backend/src/modules/share/share.render.js`, `backend/tests/share.test.js`, `docs/share-page.md`, `frontend/vite.config.js` (proxy `/share`), `deploy/staging/server.mjs:75` | S · Role D mở `/share/movies/:id` trên staging (bỏ qua SPA fallback và Preview policy), rồi kiểm tra HTTP thật. |
| HTML5, Flexbox/Grid, Tailwind, shadcn/ui, nhất quán UI | Một phần | `frontend/src/layouts/PublicLayout.jsx:177`, `frontend/components.json`, `frontend/src/styles/globals.css:1`, `frontend/src/features/admin/AdminMoviesPage.jsx:301` | M · Đồng nhất controls, spacing và typography ở các màn hình tự dựng. |
| Customer 360/768/1280, admin desktop | Chưa xác minh | `frontend/src/layouts/PublicLayout.jsx:53`, `frontend/src/layouts/DashboardLayout.jsx:96` | M · Soát luồng chính và overflow ở các viewport yêu cầu. |
| Bàn phím, focus, nhãn, alt và contrast | Một phần | `frontend/src/components/dialog.test.jsx`, `frontend/src/features/cinema/cinema.ui.test.jsx`, `frontend/src/features/movies/MoviePoster.jsx:15` | M · Đã kiểm tra nhãn đóng và trả focus của dialog. Rà screen reader và đo contrast trên các trạng thái. |
| Loading, success, error, empty | Một phần | `frontend/src/features/booking/ShowtimeSeatMapPage.jsx:39`, `frontend/src/features/checkin/CheckinPage.jsx:105`, `frontend/src/features/cinema/AdminCinemaPages.jsx:24` | M · Kiểm tra nhất quán theo route và bổ sung phản hồi lưu thành công khi cần. |
| Xác nhận trước thao tác khó đảo ngược | Một phần | `frontend/src/features/cinema/AdminCinemaPages.jsx`, `frontend/src/features/cinema/cinema.ui.test.jsx` | M · Đã xác nhận khi xóa rạp/phòng hoặc thay sơ đồ hiện có. Rà chuyển trạng thái suất và soát vé. |
| Tiếng Việt có dấu, VND và Asia/Ho_Chi_Minh qua Intl | Một phần | `frontend/src/lib/format.js`, `frontend/src/components/ui/dialog.jsx:57`, `frontend/src/features/tickets/TicketDetailPage.jsx:4`, `frontend/src/features/admin/AdminPricesPage.jsx:119` | M · Nút đóng dialog đã có nhãn tiếng Việt. Gom formatter ở các màn hình vé, phim, báo cáo và soát vé, thay giá mẫu viết tay. |
