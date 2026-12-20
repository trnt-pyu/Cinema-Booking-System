# Đối chiếu kiến trúc frontend

Đối chiếu `docs/frontend-architecture.md` (tự ghi baseline `92900f6`) với `frontend/src` tại `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`. Tập trung cây route, phân loại state và các module được tài liệu mô tả; các nhận định lịch sử tại baseline không phải lỗi của bản audit ban đầu. Số dòng dưới đây thuộc mã hiện tại.

| Nhận định trong tài liệu | Mã hiện tại | Bằng chứng |
|---|---|---|
| Cây route auth chỉ nêu login/register/verify-email/profile. | Thêm `/forgot-password` và `/reset-password`. | `frontend/src/app/router.jsx:54`, `frontend/src/app/router.jsx:55` |
| Cây public không có account bookings. | Có danh sách và chi tiết booking, cả hai yêu cầu customer. | `frontend/src/app/router.jsx:58`, `frontend/src/app/router.jsx:59` |
| Cây booking chỉ có demo và sơ đồ ghế. | Có thêm `/booking/checkout`. | `frontend/src/app/router.jsx:63` |
| Demo và showcase được liệt kê như trang bình thường. | Ngoài test mode, chúng chuyển lần lượt tới `/movies` và `/`. | `frontend/src/app/router.jsx:62`, `frontend/src/app/router.jsx:67` |
| Admin index và bookings là placeholder; payments và system là placeholder. | Index dùng `DashboardPage`, bookings dùng `AdminBookingsPage`; payments và system chuyển hướng. | `frontend/src/app/router.jsx:86`, `frontend/src/app/router.jsx:95`, `frontend/src/app/router.jsx:96`, `frontend/src/app/router.jsx:98` |
| Cây admin không nêu combos. | `/admin/combos` yêu cầu admin. | `frontend/src/app/router.jsx:93` |
| Auth không bootstrap refresh khi mount với session rỗng. | Đọc user ID từ sessionStorage và thử refresh khi có ID hợp lệ. | `frontend/src/features/auth/AuthProvider.jsx:11`, `frontend/src/features/auth/AuthProvider.jsx:44` |
| Phân loại state và mục Booking nói chưa có UI tạo booking/thanh toán hoặc `useReducer`. | `BookingFlowPage` dùng reducer, lưu/khôi phục một phần state qua sessionStorage và có các query checkout. | `frontend/src/features/booking/BookingFlowPage.jsx:38`, `frontend/src/features/booking/BookingFlowPage.jsx:394` |
| Sơ đồ state không nêu state account. | Danh sách dùng URL search params cho page/status và Query cache theo user, page, status. | `frontend/src/features/account/BookingHistoryPage.jsx:39`, `frontend/src/features/account/BookingHistoryPage.jsx:47` |
| Bảng module mô tả Booking chủ yếu là seat map và không có Account. | Có module account cho danh sách/chi tiết; booking có trang flow riêng. | `frontend/src/app/router.jsx:15`, `frontend/src/app/router.jsx:22`, `frontend/src/features/account/BookingHistoryPage.jsx:37` |
| Bảng module admin mô tả index/bookings/payments/system dùng `AdminPlaceholder`. | Router dùng các trang dashboard, bookings và redirect; còn module `AdminCombosPage`. | `frontend/src/app/router.jsx:27`, `frontend/src/app/router.jsx:33`, `frontend/src/app/router.jsx:34`, `frontend/src/app/router.jsx:86`, `frontend/src/app/router.jsx:95` |

Đây là đối chiếu tĩnh các phạm vi trên, không phải kiểm chứng toàn bộ nhận định API, hiệu năng, UI hoặc backend trong tài liệu gốc.

Tài liệu chính đã được viết lại tại [frontend-architecture.md](../../../frontend-architecture.md) theo mã HEAD `11a60bd`; bảng trên giữ lại lịch sử đối chiếu snapshot cũ. `AdminBookingsPage` được import tại `frontend/src/app/router.jsx:34` và dùng tại `:95`.
