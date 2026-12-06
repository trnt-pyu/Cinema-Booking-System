# C-08 — Customer Booking History & Admin Booking Management

## Phạm vi và liên kết

- Issue triển khai: `#31`.
- Dependency A-07 Authorization/RBAC: `#12`.
- Dependency C-05 Booking/Seat hold: `#28`.
- Dependency C-06 Payment: `#29`.
- Dependency C-07 Checkout integration: `#30`.
- Tích hợp B-07 Reports: `#21`.
- Related cancellation/security handoff: `#32`, `#46`.
- API: customer history/detail và admin booking list.
- API handoff cho A-11 Customer UI và B-10 Administrative Booking UI tại `/admin/bookings`.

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
- PostgreSQL: `backend/tests/integration/booking.history-check.mjs` (đã đăng ký trong `npm run test:integration`)
- Bao gồm xác thực route, role denial, Guest denial, manager cinema scope, non-owner lookup, sort allowlist, range validation, state consistency và không trả owner ID/PII.
- PostgreSQL matrix kiểm chứng owner/non-owner, history rỗng, Guest denial, unassigned/out-of-scope Manager, date/status/query/pagination, item snapshot, Payment/Ticket state, masked PII và `Cache-Control: no-store`.

## 06 - Booking & Payment Flow

- Booking read model không ghi hoặc chuyển trạng thái nghiệp vụ.
- `booking.status` luôn là nguồn sự thật cho UI/report.
- `payment.status` và `payment.confirmationStatus` được trả độc lập để tích hợp A-11/B-10 không suy luận sai rằng Payment succeeded đã hoàn tất confirmation.
- `tickets.count/byStatus` phản ánh Ticket đã phát hành; API không trả QR/manual credentials.
- Snapshot `booking_seats.unit_price_vnd` và `booking_items.unit_price_vnd` được đọc trực tiếp, không tính lại từ catalog hiện tại.

## 05 - Frontend Ownership & Integration

- Customer booking-history UI thuộc A-11 (`/account/bookings`).
- Administrative Booking Management UI thuộc B-10 PR #134 (`/admin/bookings`).
- C-08 chỉ bàn giao endpoint, DTO, pagination/error contract, test API và dữ liệu QA; không giữ `AdminBookingsPage`, `booking.api.js` hoặc route UI trùng lặp trong PR này.
- Role A/B được phép integrate cache/UI theo scope; authorization vẫn được thực thi server-side bằng JWT, live `staff_assignments` và IDOR lookup.

## 08 - Testing & Coverage

### Backend

```text
cd backend
npm test -- --run tests/booking.history.test.js
```

Kết quả local sau bổ sung C-08 (06/12/2026):

- Targeted backend: 47/47 tests PASS (booking history, booking creation/hold, payment confirmation, reports).
- Full backend suite: 362/362 tests PASS.

### Integration / CI

- PostgreSQL suite chạy qua `npm run test:integration` trên database `cinema_test`.
- Kết quả local và workflow của final candidate phải được cập nhật sau khi các thay đổi review được đồng bộ.
- Không dùng kết quả local thay cho GitHub Actions final HEAD.

### Contract

OpenAPI đã bổ sung:

- `GET /api/v1/bookings/me`
- `GET /api/v1/bookings/{referenceCode}`
- `GET /api/v1/admin/bookings`
- schema `CustomerBookingItem`, `AdminBookingItem`, `BookingPageResponse`, `AdminBookingPageResponse`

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
- [x] Sort allowlist và date range validation.
- [x] Booking/Payment/Ticket state read model nhất quán.
- [x] IDOR tests.
- [x] API contract bàn giao cho A-11/B-10.
- [ ] Gắn workflow CI và ảnh vào Google Docs Tabs 04/06/08/11 sau khi PR cập nhật.

## Google Docs handoff

- **Tab 04 – Authentication & Security:** dùng ma trận Contract IDOR ở trên.
- **Tab 06 – Booking & Payment Flow:** dùng phần state read model, OpenAPI response examples và link handoff.
- **Tab 08 – Testing & Coverage:** copy ma trận test và kết quả từ CI của PR #129.
- **Tab 11 – Git History & Contributions:** liên kết Issue #31, PR #129 và các commit trên PR sau khi review hoàn tất.
