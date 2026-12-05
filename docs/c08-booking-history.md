# C-08 — Customer Booking History & Admin Booking Management

## Phạm vi và liên kết

- Issue triển khai: `#31`.
- Dependency A-07 Authorization/RBAC: `#12`.
- Dependency/tích hợp B-07 Reports: `#21`.
- API: customer history/detail và admin booking list.
- UI: `/bookings/history` và `/admin/bookings`.

## 04 - Authentication & Security

### Contract IDOR

| Trường hợp | Request | Kết quả |
| --- | --- | --- |
| Customer lấy lịch sử | `GET /api/v1/bookings/me` | Chỉ `bookings.user_id = JWT userId`; client không gửi được owner filter |
| Customer lấy booking của mình | `GET /api/v1/bookings/{referenceCode}` | `200` |
| Customer A thử mã của Customer B | JWT A + mã B | `404 BOOKING_NOT_FOUND`; không tiết lộ booking tồn tại |
| Admin xem danh sách | `GET /api/v1/admin/bookings` | Dữ liệu toàn hệ thống |
| Manager không phân công rạp | JWT role manager + assignments rỗng | `403 FORBIDDEN_CINEMA_SCOPE` |
| Manager xem rạp ngoài scope | `cinemaId` ngoài `cinemaIds` live | `403 FORBIDDEN_CINEMA_SCOPE` |
| Staff/Customer gọi admin list | Bearer token hợp lệ nhưng sai role | `403 FORBIDDEN_ROLE` |

Tất cả response lịch sử/quản trị dùng `Cache-Control: no-store`. Admin list chỉ trả tên Guest và email đã che; không trả `userId`, số điện thoại hoặc email đầy đủ. Customer response không trả PII chủ booking.

### Kiểm thử tự động

- Backend: `backend/tests/booking.history.test.js`
- Bao gồm xác thực route, role denial, manager cinema scope, non-owner lookup và kiểm tra không trả owner ID/PII.

## 05 - Frontend Architecture & UI

- Customer history:
  - Route bảo vệ chỉ cho `customer`.
  - Bộ lọc trạng thái và pagination.
  - Hiển thị mã booking, phim, suất, rạp, ghế, tổng tiền và đủ bốn trạng thái.
- Admin booking management:
  - Route chỉ cho `admin`, `manager`.
  - Manager dùng đúng `assignedCinemaId` được Dashboard chọn từ A-07.
  - Admin có thể lọc `cinemaId`, trạng thái, khoảng ngày và một phần mã booking.
  - Summary status và confirmed revenue hỗ trợ đối soát với B-07.
- Hai trang dùng chung `booking.api.js`, React Query và `LoadingState`/`EmptyState`/`ErrorState`.

- [Ảnh Booking History](evidence/C-08/booking-history.png)
- [Ảnh Admin Booking Management](evidence/C-08/admin-bookings.png)

Ảnh được chụp từ hai route đã triển khai bằng fixture QA tổng hợp, không chứa dữ liệu production.

## 08 - Testing & Coverage

### Backend

```text
cd backend
npm test -- --run tests/booking.history.test.js
```

Kết quả 05/12/2026:

- Targeted: 31/31 tests PASS (booking history, booking hold, reports).
- Full backend suite: 266/266 tests PASS.

### Frontend

```text
cd frontend
npm test -- --run src/features/booking/booking.management.test.jsx
```

Kết quả 05/12/2026:

- Targeted: 35/35 tests PASS (booking management, admin modules, router).
- Full frontend suite: 161/161 tests PASS.
- Production build: PASS.

### Contract

OpenAPI đã bổ sung:

- `GET /api/v1/bookings/me`
- `GET /api/v1/bookings/{referenceCode}`
- `GET /api/v1/admin/bookings`
- schema `BookingListItem`, `BookingPageResponse`, `AdminBookingPageResponse`

## Dữ liệu tổng hợp cho B-07

Admin booking summary trả:

- `totalBookings`
- `byStatus.pending|confirmed|cancelled|expired`
- `confirmedRevenueVnd` — chỉ tổng booking `confirmed`

Report B-07 vẫn đọc booking confirmed qua repository hiện tại và áp dụng cùng cinema scope; điều này tránh đếm đơn pending/cancelled/expired vào doanh thu hoặc vé bán.

## Handoff checklist

- [x] Customer chỉ xem đơn của mình.
- [x] Admin xem dữ liệu toàn hệ thống.
- [x] Manager bị giới hạn theo cinema scope.
- [x] Pagination/filter.
- [x] IDOR tests.
- [x] UI và API dùng cùng response contract.
- [ ] Gắn kết quả PR, test và ảnh Google Docs khi PR được tạo.
